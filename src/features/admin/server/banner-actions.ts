'use server';

import { wholeNumberField } from '@/lib/form-number';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { revalidateSllContent } from '@/features/sll/server/content-cache';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { db } from '@/server/db';
import {
  learningBanners,
  learningNodeDrafts,
  learningNodeHistory,
  type LearningNodeDraftData,
} from '@/server/db/schema';
import { parseEditorIntent } from '../editor-intent';
import { swapWithNeighbor } from '../structure-rules';
import { requireAdmin } from './access';
import {
  getNodeDraftForUpdate,
  readPreviousNodeVersion,
  saveNodeDraft,
  withNodeDraftLock,
} from './node-drafts';
import { isSafeContentDestination } from '@/lib/urls';
import {
  availableLearningSlug,
  lockLearningCollection,
  matchesLearningCollection,
  parseLearningOrder,
  readLearningCollection,
  writeLearningOrder,
} from './structure-order';

import type {
  BannerActionState,
  EditorActionState,
  StructureActionState,
} from '../structure-types';

const schema = z.object({
  id: z.string().uuid().optional(),
  label: z.string().trim().max(80),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(600),
  buttonLabel: z.string().trim().min(1).max(80),
  destination: z.string().trim().min(1).max(500),
  imageAlt: z.string().trim().max(300),
  position: z.number().int().min(0).max(999),
});

function textField(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

function validDestination(value: string) {
  return isSafeContentDestination(value);
}

export async function saveSllBanner(
  _previous: BannerActionState,
  formData: FormData,
): Promise<BannerActionState> {
  await requireAdmin();
  const rawId = textField(formData, 'id');
  const positionText = textField(formData, 'position');
  const parsed = schema.safeParse({
    id: rawId || undefined,
    label: textField(formData, 'label'),
    title: textField(formData, 'title'),
    description: textField(formData, 'description'),
    buttonLabel: textField(formData, 'buttonLabel'),
    destination: textField(formData, 'destination'),
    imageAlt: textField(formData, 'imageAlt'),
    position: wholeNumberField(positionText),
  });
  if (!parsed.success)
    return { message: 'Confira o título, texto, destino e posição.', saved: false };
  if (!validDestination(parsed.data.destination)) {
    return {
      message: 'Use um endereço desta plataforma ou um link que comece com https://.',
      saved: false,
    };
  }

  const existingId = parsed.data.id?.toLowerCase();
  // Position is set at creation and then changed only through the list.
  const values = {
    label: parsed.data.label || null,
    title: parsed.data.title,
    description: parsed.data.description,
    buttonLabel: parsed.data.buttonLabel,
    destination: parsed.data.destination,
    ...(formData.has('imageAlt') ? { imageAlt: parsed.data.imageAlt || null } : {}),
  };
  try {
    if (existingId) {
      const available = await withNodeDraftLock('banner', existingId, async (tx) => {
        const current = await tx.query.learningBanners.findFirst({
          columns: { status: true },
          where: and(eq(learningBanners.id, existingId), isNull(learningBanners.archivedAt)),
        });
        if (!current) return false;
        if (current.status === 'published') {
          await saveNodeDraft('banner', existingId, values, tx);
          return true;
        }
        await tx.update(learningBanners).set(values).where(eq(learningBanners.id, existingId));
        return true;
      });
      if (!available) return { message: 'Este banner não está disponível.', saved: false };
    }
    const bannerId =
      existingId ??
      (await db.transaction(async (tx) => {
        await lockLearningCollection(tx, 'banner', null);
        const slug = await availableLearningSlug(tx, 'banner', null, parsed.data.title);
        const [created] = await tx
          .insert(learningBanners)
          .values({ ...values, position: parsed.data.position, slug, status: 'draft' })
          .returning({ id: learningBanners.id });
        return created?.id;
      }));
    if (!bannerId) return { message: 'Não consegui guardar este banner.', saved: false };
    revalidatePath('/admin/banners');
    revalidatePath('/sll');
    revalidatePath('/');
    return { message: 'Rascunho salvo. Publique quando estiver pronto.', saved: true, bannerId };
  } catch (error) {
    console.error('[learning-content] Could not save banner.', {
      editing: Boolean(existingId),
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return { message: 'Não consegui guardar. Atualize a página e tente de novo.', saved: false };
  }
}

/** Apply only fields present in the draft. */
function bannerDraftValues(
  banner: { description: string; buttonLabel: string; destination: string },
  data: LearningNodeDraftData | undefined,
) {
  return {
    ...(data?.label !== undefined ? { label: data.label } : {}),
    ...(data?.title !== undefined ? { title: data.title } : {}),
    ...(data?.description !== undefined
      ? { description: data.description ?? banner.description }
      : {}),
    ...(data?.buttonLabel !== undefined
      ? { buttonLabel: data.buttonLabel ?? banner.buttonLabel }
      : {}),
    ...(data?.destination !== undefined
      ? { destination: data.destination ?? banner.destination }
      : {}),
    ...(data?.imageAlt !== undefined ? { imageAlt: data.imageAlt } : {}),
    ...(data?.imageStorageKey !== undefined ? { imageStorageKey: data.imageStorageKey } : {}),
  };
}

const unavailable = {
  saved: false,
  message: 'Este banner não está disponível. Atualize a página.',
};

/**
 * Publish a draft or restore history while holding the same node lock as concurrent edits.
 */
async function publishBanner(
  id: string,
  source: 'draft' | 'history' = 'draft',
): Promise<StructureActionState> {
  return withNodeDraftLock('banner', id, async (tx) => {
    const replacement =
      source === 'history' ? await readPreviousNodeVersion(tx, 'banner', id) : undefined;
    if (source === 'history' && !replacement) {
      return { saved: false, message: 'Não há versão anterior deste banner.' };
    }

    const banner = await tx.query.learningBanners.findFirst({
      where: and(eq(learningBanners.id, id), isNull(learningBanners.archivedAt)),
    });
    if (!banner) return unavailable;
    const draft = await getNodeDraftForUpdate(tx, 'banner', id);
    if (replacement && draft)
      return {
        saved: false,
        message: 'Descarte ou publique o rascunho antes de voltar à versão anterior.',
      };
    const data = replacement ?? draft?.data;
    // An explicit null removes the draft image or description and must fail publication.
    const imageStorageKey =
      data?.imageStorageKey !== undefined ? data.imageStorageKey : banner.imageStorageKey;
    const imageAlt = data?.imageAlt !== undefined ? data.imageAlt : banner.imageAlt;
    const destination = data?.destination ?? banner.destination;
    if (!imageStorageKey)
      return { saved: false, message: 'Envie a imagem do banner antes de publicar.' };
    if (!imageAlt)
      return {
        saved: false,
        message: 'Escreva a descrição da imagem e salve antes de publicar.',
      };
    if (!destination || !validDestination(destination))
      return { saved: false, message: 'Confira o destino do banner e salve antes de publicar.' };
    const previous = {
      label: banner.label,
      title: banner.title,
      description: banner.description,
      buttonLabel: banner.buttonLabel,
      destination: banner.destination,
      imageAlt: banner.imageAlt,
      imageStorageKey: banner.imageStorageKey,
    };
    await tx
      .insert(learningNodeHistory)
      .values({ kind: 'banner', nodeId: id, data: previous })
      .onConflictDoUpdate({
        target: [learningNodeHistory.kind, learningNodeHistory.nodeId],
        set: { data: previous },
      });
    await tx
      .update(learningBanners)
      .set({ ...bannerDraftValues(banner, data), status: 'published' })
      .where(eq(learningBanners.id, id));
    if (draft)
      await tx
        .delete(learningNodeDrafts)
        .where(and(eq(learningNodeDrafts.kind, 'banner'), eq(learningNodeDrafts.nodeId, id)));
    return { saved: true, message: '' };
  });
}

function formBannerId(form: FormData) {
  const id = z.string().uuid().safeParse(form.get('id'));
  return id.success ? id.data.toLowerCase() : null;
}

export async function publishSllBanner(form: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const id = formBannerId(form);
  if (!id) return unavailable;
  const result = await publishBanner(id);
  if (!result.saved) return result;
  revalidateSllContent();
  revalidatePath('/admin/banners');
  revalidatePath('/sll');
  return { saved: true, message: 'Banner publicado. As alunas já veem esta versão.' };
}

export async function discardSllBannerDraft(form: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const id = formBannerId(form);
  if (!id) return unavailable;
  const removed = await db
    .delete(learningNodeDrafts)
    .where(and(eq(learningNodeDrafts.kind, 'banner'), eq(learningNodeDrafts.nodeId, id)))
    .returning({ nodeId: learningNodeDrafts.nodeId });
  if (!removed.length) return { saved: false, message: 'Não há rascunho para descartar.' };
  revalidatePath('/admin/banners');
  return { saved: true, message: 'Rascunho descartado. A versão publicada continua igual.' };
}

export async function restoreSllBannerVersion(form: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const id = formBannerId(form);
  if (!id) {
    return unavailable;
  }

  const result = await publishBanner(id, 'history');
  if (!result.saved) return result;
  revalidateSllContent();
  revalidatePath('/admin/banners');
  revalidatePath('/sll');
  return { saved: true, message: 'A versão anterior do banner voltou para as alunas.' };
}

export async function archiveSllBanner(form: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const id = formBannerId(form);
  if (!id) return unavailable;
  const archived = await withNodeDraftLock(
    'banner',
    id,
    async (tx) => {
      const banner = await tx.query.learningBanners.findFirst({
        where: and(eq(learningBanners.id, id), isNull(learningBanners.archivedAt)),
      });
      if (!banner) return false;
      // Fold pending edits into the archived banner so it returns as one draft on restore.
      const draft = await getNodeDraftForUpdate(tx, 'banner', id);
      await tx
        .update(learningBanners)
        .set({ ...bannerDraftValues(banner, draft?.data), archivedAt: new Date(), status: 'draft' })
        .where(eq(learningBanners.id, id));
      await tx
        .delete(learningNodeDrafts)
        .where(and(eq(learningNodeDrafts.kind, 'banner'), eq(learningNodeDrafts.nodeId, id)));
      return true;
    },
    (tx) => lockLearningCollection(tx, 'banner', null),
  );
  if (!archived) return unavailable;
  revalidateSllContent();
  revalidatePath('/admin/banners');
  revalidatePath('/admin/arquivados');
  revalidatePath('/sll');
  return { saved: true, message: 'Banner arquivado. Ele fica em Itens arquivados.' };
}

/** Restore an archived banner as a draft. */
export async function restoreSllBanner(form: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const id = formBannerId(form);
  if (!id) return unavailable;
  const restored = await db.transaction(async (tx) => {
    await lockLearningCollection(tx, 'banner', null);
    return tx
      .update(learningBanners)
      .set({ archivedAt: null, status: 'draft' })
      .where(and(eq(learningBanners.id, id), isNotNull(learningBanners.archivedAt)))
      .returning({ id: learningBanners.id });
  });
  if (!restored.length) return { saved: false, message: 'Este banner não está arquivado.' };
  revalidateSllContent();
  revalidatePath('/admin/arquivados');
  revalidatePath('/admin/banners');
  return { saved: true, message: 'Banner restaurado como rascunho.' };
}

export async function moveSllBanner(
  formData: FormData,
  direction: 'up' | 'down',
): Promise<StructureActionState> {
  await requireAdmin();
  const id = formBannerId(formData);
  if (!id || (direction !== 'up' && direction !== 'down')) {
    return unavailable;
  }

  const result = await db.transaction(async (tx) => {
    await lockLearningCollection(tx, 'banner', null);
    const rows = await readLearningCollection(tx, 'banner', null);
    if (!rows.some((item) => item.id === id)) {
      return unavailable;
    }

    const ordered = swapWithNeighbor(
      rows.map((item) => item.id),
      id,
      direction,
    );
    if (!ordered) {
      return {
        saved: false,
        message: direction === 'up' ? 'Este banner já é o primeiro.' : 'Este banner já é o último.',
      };
    }

    await writeLearningOrder(
      tx,
      'banner',
      ordered.map((item) => item.id),
    );
    return {
      saved: true,
      message: direction === 'up' ? 'Banner movido para cima.' : 'Banner movido para baixo.',
    };
  });
  if (!result.saved) {
    return result;
  }

  revalidateSllContent();
  revalidatePath('/admin/banners');
  revalidatePath('/sll');
  return result;
}

/**
 * Dispatch the editor form intent and return feedback for the live region.
 */
export async function runSllBannerAction(
  _previous: EditorActionState,
  form: FormData,
): Promise<EditorActionState> {
  const intent = parseEditorIntent(form.get('intent'));
  if (!intent) return { saved: false, message: 'Atualize a página e tente de novo.' };
  try {
    const result =
      intent === 'publish'
        ? await publishSllBanner(form)
        : intent === 'discard'
          ? await discardSllBannerDraft(form)
          : intent === 'restore'
            ? await restoreSllBannerVersion(form)
            : intent === 'archive'
              ? await archiveSllBanner(form)
              : await moveSllBanner(form, intent);
    return { ...result, intent };
  } catch (error) {
    unstable_rethrow(error);
    console.error('[learning-content] Banner editor action failed.', {
      intent,
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return { saved: false, message: 'Não consegui concluir. Atualize a página e tente de novo.' };
  }
}

/** Apply the submitted order only if every current banner is represented. */
export async function reorderSllBanners(
  formData: FormData,
): Promise<{ saved: boolean; message: string }> {
  await requireAdmin();
  const order = parseLearningOrder(formData);
  if (!order) {
    return { saved: false, message: 'Atualize a página e tente de novo.' };
  }

  const reordered = await db.transaction(async (tx) => {
    await lockLearningCollection(tx, 'banner', null);
    const rows = await readLearningCollection(tx, 'banner', null);
    if (!matchesLearningCollection(rows, order)) {
      return false;
    }

    await writeLearningOrder(tx, 'banner', [...order]);
    return true;
  });
  if (!reordered) {
    return { saved: false, message: 'Os banners mudaram. Atualize a página e tente de novo.' };
  }

  revalidateSllContent();
  revalidatePath('/admin/banners');
  revalidatePath('/sll');
  return { saved: true, message: 'Nova ordem salva.' };
}
