'use server';

import { parseManualAccessTerm } from '@/features/products/manual-access-term';

import { and, eq, isNull, sql } from 'drizzle-orm';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { desc } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { revalidateAdminOverview } from './overview-cache';
import { getAdminOverview } from './overview';
import { countOnlineStudents, getOnlineStudents } from './online';
import { changePresenceVisibility } from './presence-visibility-actions';
import { revalidateSllContent } from '@/features/sll/server/content-cache';
import { z } from 'zod';
import { requireAdmin } from './access';
import { parseLessonEdit, type LessonEditInput } from '../lesson-edit';
import {
  getEditableLessonBlocks,
  saveNodeDraft,
  withNodeDraftLock,
  type DbTransaction,
} from './node-drafts';
import { removeStorageKeyIfUnused } from './storage-references';
import { db } from '@/server/db';
import {
  learningContentBlocks,
  learningLessons,
  hotmartProductMappings,
  hotmartPurchases,
  hotmartPurchaseAccessRevocations,
  productAccessEvents,
  manualProductGrants,
  studentProducts,
  user,
  type LearningContentBlockData,
} from '@/server/db/schema';
import {
  archiveLearningNode as archiveStructureNode,
  moveLearningNode as moveStructureNode,
  reorderLearningNodes as reorderStructureNodes,
  restoreLearningNode as restoreStructureNode,
  saveLearningNode as saveStructureNode,
  setLearningNodePublication as setStructureNodePublication,
  setFeaturedCourse as setFeaturedCourseAction,
  publishNodeDraft as publishNodeDraftAction,
  discardNodeDraft as discardNodeDraftAction,
  restorePreviousNodeVersion as restorePreviousNodeVersionAction,
} from './structure-actions';
import {
  reorderSllBanners,
  restoreSllBanner,
  runSllBannerAction,
  saveSllBanner,
} from './banner-actions';
import {
  reorderSllResources,
  restoreSllResource,
  runSllResourceAction,
  saveSllResource,
} from './resource-actions';
import { runSllCopyAction, saveSllCopy } from './copy-actions';
import {
  createAccount,
  endAccountSessions,
  generateStudentTemporaryPassword,
  resetStudentPassword,
  saveAccount,
  setAccountBlocked,
  type AccountActionState,
  type NewAccountState,
  type TemporaryPasswordState,
} from './account-actions';
import type { BannerActionState, EditorActionState, ResourceActionState } from '../structure-types';

export type LessonEditState = { message: string; saved: boolean };

type EditedBlock = LessonEditInput['blocks'][number];

// Dados do bloco no rascunho de uma aula publicada; arquivos e imagens mantêm o que já foi enviado.
function draftBlockData(
  edited: EditedBlock,
  originalData: Record<string, unknown>,
): LearningContentBlockData {
  if (edited.kind === 'text') return { text: edited.text };
  if (edited.kind === 'link') return { label: edited.label, url: edited.url, note: edited.note };
  if (edited.kind === 'video')
    return { provider: 'pandavideo', videoId: edited.videoId, note: edited.note };
  if (edited.kind === 'file') {
    if (typeof originalData.storageKey !== 'string') throw new Error('Arquivo sem material.');
    return {
      storageKey: originalData.storageKey,
      contentType: String(originalData.contentType ?? 'application/octet-stream'),
      size: Number(originalData.size ?? 0),
      fileName: edited.fileName,
      ...(edited.attachedTo ? { attachedTo: edited.attachedTo } : {}),
    };
  }
  if (typeof originalData.storageKey !== 'string') throw new Error('Imagem sem arquivo.');
  return {
    storageKey: originalData.storageKey,
    contentType: String(originalData.contentType ?? 'image/webp'),
    size: Number(originalData.size ?? 0),
    alt: edited.alt,
  };
}

// Dados gravados direto num bloco existente de aula em rascunho.
function savedBlockData(
  edited: EditedBlock,
  originalData: Record<string, unknown>,
): LearningContentBlockData {
  if (edited.kind === 'text') return { text: edited.text };
  if (edited.kind === 'link') return { url: edited.url, label: edited.label, note: edited.note };
  if (edited.kind === 'video')
    return { provider: 'pandavideo', videoId: edited.videoId, note: edited.note };
  if (edited.kind === 'image') {
    if (typeof originalData.storageKey !== 'string') throw new Error('Imagem sem arquivo.');
    return {
      storageKey: originalData.storageKey,
      contentType:
        typeof originalData.contentType === 'string' ? originalData.contentType : 'image/webp',
      size: typeof originalData.size === 'number' ? originalData.size : 0,
      alt: edited.alt,
    };
  }
  if (typeof originalData.storageKey !== 'string') throw new Error('Arquivo sem material.');
  return {
    storageKey: originalData.storageKey,
    contentType:
      typeof originalData.contentType === 'string'
        ? originalData.contentType
        : 'application/octet-stream',
    size: typeof originalData.size === 'number' ? originalData.size : 0,
    fileName: edited.fileName,
    ...(edited.attachedTo ? { attachedTo: edited.attachedTo } : {}),
  };
}

type ProductAccessDraft = Record<
  'email' | 'product' | 'action' | 'termMode' | 'termDate' | 'reason',
  string
>;

export type ProductAccessState = {
  message: string;
  saved: boolean;
  currentAccess?: string[];
  draft?: ProductAccessDraft;
};

type ProductAccessChange = 'changed' | 'unchanged';

async function grantProductAccess(
  tx: DbTransaction,
  userId: string,
  product: 'sll' | 'loja-pronta',
  expiresAt: Date,
): Promise<ProductAccessChange> {
  await tx.insert(studentProducts).values({ userId, product }).onConflictDoNothing();
  const [granted] = await tx
    .insert(manualProductGrants)
    .values({ userId, product, expiresAt })
    .onConflictDoUpdate({
      target: [manualProductGrants.userId, manualProductGrants.product],
      set: { expiresAt },
      setWhere: sql`${manualProductGrants.expiresAt} is distinct from ${expiresAt}`,
    })
    .returning({ userId: manualProductGrants.userId });
  return granted ? 'changed' : 'unchanged';
}

async function revokeProductAccess(
  tx: DbTransaction,
  userId: string,
  product: 'sll' | 'loja-pronta',
): Promise<ProductAccessChange> {
  const removed = await tx
    .delete(studentProducts)
    .where(and(eq(studentProducts.userId, userId), eq(studentProducts.product, product)))
    .returning({ userId: studentProducts.userId });
  if (removed.length === 0) return 'unchanged';
  await tx
    .delete(manualProductGrants)
    .where(and(eq(manualProductGrants.userId, userId), eq(manualProductGrants.product, product)));
  if (product === 'sll')
    await tx.execute(sql`
    update historical_sll_purchases set revoked_at = now()
    where user_id = ${userId} and revoked_at is null
  `);
  // Preserve the paid transaction and exclude only the selected area from its grants.
  const purchases = await tx
    .select({ transaction: hotmartPurchases.transaction })
    .from(hotmartPurchases)
    .innerJoin(
      hotmartProductMappings,
      and(
        eq(hotmartProductMappings.productUcode, hotmartPurchases.productUcode),
        eq(hotmartProductMappings.access, product),
      ),
    )
    .where(and(eq(hotmartPurchases.userId, userId), eq(hotmartPurchases.active, true)));
  if (purchases.length)
    await tx
      .insert(hotmartPurchaseAccessRevocations)
      .values(purchases.map(({ transaction }) => ({ transaction, product })))
      .onConflictDoNothing();
  return 'changed';
}

function productAccessFailure(form: FormData, message: string): ProductAccessState {
  const field = (name: keyof ProductAccessDraft, limit: number) => {
    const value = form.get(name);
    return typeof value === 'string' ? value.slice(0, limit) : '';
  };

  return {
    message,
    saved: false,
    draft: {
      email: field('email', 254),
      product: field('product', 16),
      action: field('action', 16),
      termMode: field('termMode', 16),
      termDate: field('termDate', 10),
      reason: field('reason', 500),
    },
  };
}

/** Altera só o produto escolhido e guarda o motivo junto da identidade admin. */
export async function changeStudentProductAccess(
  _previous: ProductAccessState,
  formData: FormData,
): Promise<ProductAccessState> {
  const session = await requireAdmin('/admin/acessos');
  const emailValue = formData.get('email');
  const productValue = formData.get('product');
  const actionValue = formData.get('action');
  const reasonValue = formData.get('reason');

  if (
    typeof emailValue !== 'string' ||
    typeof productValue !== 'string' ||
    !['sll', 'loja-pronta'].includes(productValue) ||
    typeof actionValue !== 'string' ||
    !['granted', 'revoked'].includes(actionValue) ||
    typeof reasonValue !== 'string'
  ) {
    return productAccessFailure(formData, 'Confira os campos e tente de novo.');
  }

  const email = emailValue.trim().toLowerCase();
  const reason = reasonValue.trim();
  if (!z.email().max(254).safeParse(email).success || reason.length < 3 || reason.length > 500) {
    return productAccessFailure(
      formData,
      'Informe um email válido e um motivo de 3 a 500 caracteres.',
    );
  }

  const term =
    actionValue === 'granted'
      ? parseManualAccessTerm(formData, '', new Date(), { allowExpired: true })
      : null;
  if (term && !term.ok) {
    return productAccessFailure(formData, term.message);
  }

  const expiresAt = term?.ok ? term.expiresAt : null;

  const target = await db.query.user.findFirst({
    columns: { id: true },
    where: eq(user.email, email),
  });
  if (!target) {
    return productAccessFailure(formData, 'Não encontrei uma conta com esse email.');
  }

  const product = productValue as 'sll' | 'loja-pronta';
  const action = actionValue as 'granted' | 'revoked';
  const outcome = await db.transaction(async (tx): Promise<ProductAccessChange> => {
    await tx.execute(
      sql`select pg_advisory_xact_lock_shared(hashtext('hotmart-product-mappings'))`,
    );
    // Mesma trava do aviso da Hotmart, para os dois não recalcularem o acesso ao mesmo tempo.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${target.id}))`);
    const result =
      action === 'granted'
        ? await grantProductAccess(tx, target.id, product, expiresAt!)
        : await revokeProductAccess(tx, target.id, product);
    if (result === 'unchanged') return 'unchanged';

    await tx.insert(productAccessEvents).values({
      id: randomUUID(),
      targetUserId: target.id,
      actorUserId: session.user.id,
      product,
      action,
      reason,
      expiresAt,
    });
    return result;
  });

  // Mesma regra da tela de contas: linha de compra vencida não é acesso atual.
  const access = await db
    .select({ product: studentProducts.product })
    .from(studentProducts)
    .where(and(eq(studentProducts.userId, target.id), effectiveProductAccess()));
  revalidateAdminOverview();
  revalidatePath('/admin/acessos');
  revalidatePath(`/admin/contas/${target.id}`);
  revalidatePath('/perfil');
  revalidatePath('/');
  return {
    message:
      outcome === 'changed'
        ? action === 'granted'
          ? expiresAt! <= new Date()
            ? 'Prazo vencido registrado. Esta liberação não dá acesso. Outras compras válidas continuam sendo respeitadas.'
            : 'Prazo do acesso salvo e alteração registrada. Outras compras válidas continuam sendo respeitadas.'
          : 'Acesso removido e alteração registrada.'
        : action === 'granted'
          ? 'Essa conta já tinha esse acesso. Nenhuma alteração foi feita.'
          : 'Essa conta já não tinha esse acesso. Nenhuma alteração foi feita.',
    saved: outcome !== 'unchanged',
    currentAccess: access.map((item) => item.product),
  };
}

/** Mostra somente as 30 mudanças mais recentes a quem já passou pela guarda de admin. */
export async function getRecentProductAccessEvents() {
  await requireAdmin();
  return db
    .select({
      id: productAccessEvents.id,
      targetUserId: productAccessEvents.targetUserId,
      email: user.email,
      name: user.name,
      product: productAccessEvents.product,
      action: productAccessEvents.action,
      reason: productAccessEvents.reason,
      expiresAt: productAccessEvents.expiresAt,
      createdAt: productAccessEvents.createdAt,
    })
    .from(productAccessEvents)
    .innerJoin(user, eq(productAccessEvents.targetUserId, user.id))
    .orderBy(desc(productAccessEvents.createdAt))
    .limit(30);
}

/** Salva os campos básicos e os blocos de texto/link sem tocar nos outros materiais da aula. */
export async function saveLearningLesson(
  _previous: LessonEditState,
  formData: FormData,
): Promise<LessonEditState> {
  await requireAdmin();

  const lessonId = formData.get('lessonId');
  const blockIds = formData.getAll('blockId');
  if (typeof lessonId !== 'string' || blockIds.some((id) => typeof id !== 'string')) {
    return { message: 'Não foi possível ler os dados desta aula.', saved: false };
  }

  const blocks = blockIds.map((id) => {
    const blockKind = formData.get(`block:${id}:kind`);
    if (blockKind === 'text') {
      return { id, kind: 'text' as const, text: formData.get(`block:${id}:text`) };
    }
    if (blockKind === 'video') {
      return {
        id,
        kind: 'video' as const,
        provider: 'pandavideo' as const,
        videoId: formData.get(`block:${id}:videoId`),
        note: formData.get(`block:${id}:note`),
      };
    }
    if (blockKind === 'file') {
      return {
        id,
        kind: 'file' as const,
        fileName: formData.get(`block:${id}:fileName`),
        attachedTo: formData.get(`block:${id}:attachedTo`),
      };
    }
    if (blockKind === 'image') {
      return { id, kind: 'image' as const, alt: formData.get(`block:${id}:alt`) };
    }
    return {
      id,
      kind: 'link' as const,
      label: formData.get(`block:${id}:label`),
      url: formData.get(`block:${id}:url`),
      note: formData.get(`block:${id}:note`),
    };
  });

  const newBlocks = formData.getAll('newBlockKind').map((kind, index) => {
    if (kind === 'text') {
      return {
        kind,
        text: formData.get(`newBlock:${index}:text`),
      };
    }
    if (kind === 'video') {
      return {
        kind,
        provider: 'pandavideo' as const,
        videoId: formData.get(`newBlock:${index}:videoId`),
        note: formData.get(`newBlock:${index}:note`),
      };
    }
    return {
      kind,
      label: formData.get(`newBlock:${index}:label`),
      url: formData.get(`newBlock:${index}:url`),
      note: formData.get(`newBlock:${index}:note`),
    };
  });

  const parsed = parseLessonEdit({
    lessonId,
    title: formData.get('title'),
    description: formData.get('description'),
    blocks: [...blocks, ...newBlocks],
  });
  if (!parsed.success) {
    return {
      message: parsed.error.issues[0]?.message ?? 'Confira os campos e tente de novo.',
      saved: false,
    };
  }

  try {
    const result = await withNodeDraftLock(
      'lesson',
      parsed.data.lessonId,
      async (tx): Promise<LessonEditState> => {
        const lesson = await tx.query.learningLessons.findFirst({
          columns: { id: true, status: true },
          where: and(
            eq(learningLessons.id, parsed.data.lessonId),
            isNull(learningLessons.archivedAt),
          ),
        });
        if (!lesson) return { message: 'Esta aula não está disponível.', saved: false };

        const editableBlocks = await getEditableLessonBlocks(lesson.id, tx);
        const editableIds = editableBlocks
          .filter((block) => ['text', 'link', 'video', 'file', 'image'].includes(block.kind))
          .map((block) => block.id)
          .toSorted();
        const submittedIds = parsed.data.blocks
          .flatMap((block) => (block.id ? [block.id] : []))
          .toSorted();
        if (
          editableIds.length !== submittedIds.length ||
          editableIds.some((id, index) => id !== submittedIds[index])
        ) {
          return { message: 'O conteúdo mudou. Atualize a página e tente de novo.', saved: false };
        }
        const attachmentTargets = new Set(
          editableBlocks
            .filter((block) => block.kind === 'link' || block.kind === 'video')
            .map((block) => block.id),
        );
        if (
          parsed.data.blocks.some(
            (block) =>
              block.kind === 'file' && block.attachedTo && !attachmentTargets.has(block.attachedTo),
          )
        ) {
          return { message: 'Escolha um vídeo ou link desta aula para o arquivo.', saved: false };
        }
        // Cada material enviado precisa continuar igual ao da aula (mesmo tipo e, nos arquivos e
        // imagens, com o arquivo guardado). Se outra aba mudou algo, a admin recebe um
        // aviso em vez de um erro sem explicação.
        const materialChanged = parsed.data.blocks.some((edited) => {
          if (!edited.id) return false;
          const original = editableBlocks.find((block) => block.id === edited.id);
          if (!original || original.kind !== edited.kind) return true;
          return (
            (edited.kind === 'file' || edited.kind === 'image') &&
            typeof (original.data as Record<string, unknown>).storageKey !== 'string'
          );
        });
        if (materialChanged)
          return { message: 'O material mudou. Atualize a página e tente de novo.', saved: false };

        if (lesson.status === 'published') {
          const draftBlocks = parsed.data.blocks.map((edited, position) => {
            const original = edited.id
              ? editableBlocks.find((block) => block.id === edited.id)
              : null;
            if (edited.id && (!original || original.kind !== edited.kind))
              throw new Error('O material mudou. Atualize a página.');
            const originalData = (original?.data ?? {}) as Record<string, unknown>;
            const blockData = draftBlockData(edited, originalData);
            return {
              id: edited.id ?? randomUUID(),
              kind: edited.kind,
              data: blockData,
              position,
            };
          });
          await saveNodeDraft(
            'lesson',
            lesson.id,
            { title: parsed.data.title, description: parsed.data.description, blocks: draftBlocks },
            tx,
          );
          return { message: 'Rascunho salvo. Publique para mostrar às alunas.', saved: true };
        }

        await tx
          .update(learningLessons)
          .set({
            title: parsed.data.title,
            description: parsed.data.description,
          })
          .where(eq(learningLessons.id, lesson.id));

        let nextPosition = Math.max(-1, ...editableBlocks.map((block) => block.position)) + 1;
        for (const edited of parsed.data.blocks) {
          if (!edited.id) {
            if (edited.kind === 'text') {
              await tx.insert(learningContentBlocks).values({
                lessonId: lesson.id,
                kind: 'text',
                data: { text: edited.text },
                position: nextPosition++,
              });
              continue;
            }
            if (edited.kind === 'link') {
              await tx.insert(learningContentBlocks).values({
                lessonId: lesson.id,
                kind: 'link',
                data: { label: edited.label, url: edited.url, note: edited.note },
                position: nextPosition++,
              });
              continue;
            }
            if (edited.kind === 'video') {
              await tx.insert(learningContentBlocks).values({
                lessonId: lesson.id,
                kind: 'video',
                data: { provider: 'pandavideo', videoId: edited.videoId, note: edited.note },
                position: nextPosition++,
              });
            }
            continue;
          }
          const original = editableBlocks.find((block) => block.id === edited.id);
          if (!original || original.kind !== edited.kind)
            throw new Error('Tipo de bloco alterado.');
          const originalData = original.data as Record<string, unknown>;
          const data = savedBlockData(edited, originalData);
          await tx
            .update(learningContentBlocks)
            .set({ data })
            .where(
              and(
                eq(learningContentBlocks.id, edited.id),
                eq(learningContentBlocks.lessonId, lesson.id),
              ),
            );
        }
        return { message: 'A aula foi salva.', saved: true };
      },
    );
    if (result.saved) {
      revalidateSllContent();
      revalidatePath('/admin');
    }
    return result;
  } catch {
    return {
      message: 'Não consegui salvar a aula. Atualize a página e tente de novo.',
      saved: false,
    };
  }
}

/** Reordena somente os materiais da aula informada. */
export async function reorderLessonBlocks(formData: FormData): Promise<LessonEditState> {
  await requireAdmin();
  const lessonId = z.uuid().safeParse(formData.get('lessonId'));
  const ids = formData.getAll('id');
  if (
    !lessonId.success ||
    ids.some((id) => typeof id !== 'string' || !z.uuid().safeParse(id).success)
  ) {
    return { saved: false, message: 'Atualize a aula e tente de novo.' };
  }
  const result = await withNodeDraftLock(
    'lesson',
    lessonId.data,
    async (tx): Promise<LessonEditState> => {
      const lesson = await tx.query.learningLessons.findFirst({
        columns: { status: true },
        where: and(eq(learningLessons.id, lessonId.data), isNull(learningLessons.archivedAt)),
      });
      if (!lesson) return { saved: false, message: 'Aula não encontrada.' };
      const current =
        lesson.status === 'published'
          ? await getEditableLessonBlocks(lessonId.data, tx)
          : await tx.query.learningContentBlocks.findMany({
              where: eq(learningContentBlocks.lessonId, lessonId.data),
            });
      const expected = new Set(current.map((block) => block.id));
      if (
        ids.length !== expected.size ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !expected.has(id as string))
      )
        return { saved: false, message: 'Os materiais mudaram. Atualize a aula e tente de novo.' };
      if (lesson.status === 'published') {
        await saveNodeDraft(
          'lesson',
          lessonId.data,
          {
            blocks: ids.map((id, position) => ({
              ...current.find((block) => block.id === id)!,
              position,
            })),
          },
          tx,
        );
        return { saved: true, message: 'Nova ordem salva no rascunho.' };
      }
      for (const [position, id] of ids.entries())
        await tx
          .update(learningContentBlocks)
          .set({ position })
          .where(
            and(
              eq(learningContentBlocks.id, id as string),
              eq(learningContentBlocks.lessonId, lessonId.data),
            ),
          );
      return { saved: true, message: 'Ordem salva.' };
    },
  );
  if (result.saved) {
    revalidateSllContent();
    revalidatePath('/admin');
    revalidatePath(`/sll/aula/${lessonId.data}`);
  }
  return result;
}

/** Remove um material e desvincula seus arquivos sem apagar o restante da aula. */
export async function removeLessonBlock(formData: FormData): Promise<LessonEditState> {
  await requireAdmin();
  const lessonId = z.uuid().safeParse(formData.get('lessonId'));
  const blockId = z.uuid().safeParse(formData.get('blockId'));
  if (!lessonId.success || !blockId.success) return { saved: false, message: 'Material inválido.' };
  const removed = await withNodeDraftLock('lesson', lessonId.data, async (tx) => {
    const lesson = await tx.query.learningLessons.findFirst({
      columns: { status: true },
      where: and(eq(learningLessons.id, lessonId.data), isNull(learningLessons.archivedAt)),
    });
    if (!lesson) return null;
    const current =
      lesson.status === 'published'
        ? await getEditableLessonBlocks(lessonId.data, tx)
        : await tx.query.learningContentBlocks.findMany({
            where: eq(learningContentBlocks.lessonId, lessonId.data),
          });
    const block = current.find((item) => item.id === blockId.data);
    if (!block) return null;
    const blocks = current
      .filter((item) => item.id !== block.id)
      .map((item, position) => {
        if (
          item.kind === 'file' &&
          'attachedTo' in item.data &&
          item.data.attachedTo === block.id
        ) {
          const { attachedTo: _attachedTo, ...rest } = item.data;
          return { ...item, data: rest, position };
        }
        return { ...item, position };
      });
    if (lesson.status === 'published') {
      await saveNodeDraft('lesson', lessonId.data, { blocks }, tx);
      return { block, published: true };
    }
    for (const item of blocks)
      await tx
        .update(learningContentBlocks)
        .set({ data: item.data, position: item.position })
        .where(
          and(
            eq(learningContentBlocks.id, item.id),
            eq(learningContentBlocks.lessonId, lessonId.data),
          ),
        );
    await tx
      .delete(learningContentBlocks)
      .where(
        and(
          eq(learningContentBlocks.id, block.id),
          eq(learningContentBlocks.lessonId, lessonId.data),
        ),
      );
    return { block, published: false };
  });
  if (!removed) return { saved: false, message: 'O material não está mais nesta aula.' };
  if ('storageKey' in removed.block.data && typeof removed.block.data.storageKey === 'string')
    await removeStorageKeyIfUnused(removed.block.data.storageKey, 'learning-content');
  revalidateSllContent();
  revalidatePath('/admin');
  revalidatePath(`/sll/aula/${lessonId.data}`);
  return {
    saved: true,
    message: removed.published ? 'Material removido do rascunho.' : 'Material removido.',
  };
}

export async function saveLearningNode(previous: LessonEditState, data: FormData) {
  return saveStructureNode(previous, data);
}

export async function archiveLearningNode(data: FormData) {
  return archiveStructureNode(data);
}

export async function restoreLearningNode(data: FormData) {
  return restoreStructureNode(data);
}

export async function moveLearningNode(data: FormData) {
  return moveStructureNode(data);
}

export async function reorderLearningNodes(data: FormData) {
  return reorderStructureNodes(data);
}

export async function setLearningNodePublication(data: FormData) {
  return setStructureNodePublication(data);
}

export async function setFeaturedCourse(data: FormData) {
  return setFeaturedCourseAction(data);
}

export async function publishNodeDraft(data: FormData) {
  return publishNodeDraftAction(data);
}

export async function discardNodeDraft(data: FormData) {
  return discardNodeDraftAction(data);
}

export async function restorePreviousNodeVersion(data: FormData) {
  return restorePreviousNodeVersionAction(data);
}

export async function saveSllBannerForm(
  previous: BannerActionState,
  data: FormData,
): Promise<BannerActionState> {
  const result = await saveSllBanner(previous, data);
  if (result.saved && result.bannerId && !data.get('id')) {
    redirect(`/admin/banners?banner=${result.bannerId}#banner-editor`);
  }

  return result;
}

export async function runSllBannerActionForm(
  previous: EditorActionState,
  data: FormData,
): Promise<EditorActionState> {
  return runSllBannerAction(previous, data);
}

export async function restoreArchivedContent(data: FormData): Promise<void> {
  const kind = data.get('kind');
  const result =
    kind === 'banner'
      ? await restoreSllBanner(data)
      : kind === 'resource'
        ? await restoreSllResource(data)
        : await restoreStructureNode(data);
  const status = result.saved
    ? 'restaurado'
    : 'reason' in result && result.reason === 'archived-ancestor'
      ? 'origem-arquivada'
      : 'indisponivel';
  redirect(`/admin/arquivados?resultado=${status}#archive-result`);
}

export async function reorderSllBannersForm(data: FormData) {
  return reorderSllBanners(data);
}

export async function reorderSllResourcesForm(data: FormData) {
  return reorderSllResources(data);
}

export async function saveSllCopyForm(
  previous: { saved: boolean; message: string },
  data: FormData,
) {
  return saveSllCopy(previous, data);
}

export async function runSllCopyActionForm(
  previous: EditorActionState,
  data: FormData,
): Promise<EditorActionState> {
  return runSllCopyAction(previous, data);
}

export async function saveSllResourceForm(
  previous: ResourceActionState,
  data: FormData,
): Promise<ResourceActionState> {
  const result = await saveSllResource(previous, data);

  if (result.saved && result.resourceId && !data.get('id')) {
    redirect(`/admin/recursos?recurso=${result.resourceId}#resource-editor`);
  }

  return result;
}

export async function runSllResourceActionForm(
  previous: EditorActionState,
  data: FormData,
): Promise<EditorActionState> {
  return runSllResourceAction(previous, data);
}

export type {
  AccountActionState,
  NewAccountState,
  TemporaryPasswordState,
} from './account-actions';

export async function createAccountForm(previous: NewAccountState, data: FormData) {
  return createAccount(previous, data);
}

export async function saveAccountForm(previous: AccountActionState, data: FormData) {
  return saveAccount(previous, data);
}

export async function setAccountBlockedForm(previous: AccountActionState, data: FormData) {
  return setAccountBlocked(previous, data);
}

export async function endAccountSessionsForm(previous: AccountActionState, data: FormData) {
  return endAccountSessions(previous, data);
}

export async function resetStudentPasswordForm(previous: AccountActionState, data: FormData) {
  return resetStudentPassword(previous, data);
}

export async function generateStudentTemporaryPasswordForm(
  previous: TemporaryPasswordState,
  data: FormData,
) {
  return generateStudentTemporaryPassword(previous, data);
}

/** Quantas pessoas estão online agora (o número ao lado de "Online agora" no menu). */
export async function getOnlineCount(): Promise<number> {
  await requireAdmin();
  return countOnlineStudents(new Date());
}

/** Atualiza só os números e a presença, sem renderizar novamente a moldura do painel. */
export async function getAdminDashboard() {
  const [overview, { now, rows: online, total: onlineTotal }] = await Promise.all([
    getAdminOverview(),
    getOnlineStudents(),
  ]);
  return { overview, now, online, onlineTotal };
}

export async function changeStudentPresenceVisibility(form: FormData): Promise<void> {
  return changePresenceVisibility(form);
}
