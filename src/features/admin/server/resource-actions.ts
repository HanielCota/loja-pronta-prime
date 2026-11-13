'use server';

import { wholeNumberField } from '@/lib/form-number';
import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { revalidateSllContent } from '@/features/sll/server/content-cache';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { db } from '@/server/db';
import {
  learningLessons,
  learningNodeDrafts,
  learningNodeHistory,
  learningResourceLessons,
  learningResources,
  type LearningNodeDraftData,
} from '@/server/db/schema';
import { parseEditorIntent } from '../editor-intent';
import { learningSlugFromTitle, swapWithNeighbor } from '../structure-rules';
import { requireAdmin } from './access';
import { isSafeContentDestination } from '@/lib/urls';
import {
  availableLearningSlug,
  lockLearningCollection,
  matchesLearningCollection,
  parseLearningOrder,
  readLearningCollection,
  writeLearningOrder,
} from './structure-order';
import {
  getNodeDraftForUpdate,
  readPreviousNodeVersion,
  saveNodeDraft,
  withNodeDraftLock,
  type DbTransaction,
} from './node-drafts';

import type {
  EditorActionState,
  ResourceActionState,
  StructureActionState,
} from '../structure-types';

function field(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}

function safeDestination(value: string) {
  return !value || isSafeContentDestination(value);
}

export async function saveSllResource(
  _previous: ResourceActionState,
  form: FormData,
): Promise<ResourceActionState> {
  await requireAdmin();
  const rawId = field(form, 'id');
  const lessonIds = z.array(z.uuid()).max(100).safeParse(form.getAll('relatedLessonId'));
  if (!lessonIds.success) {
    return { message: 'Confira as aulas relacionadas.', saved: false };
  }

  const relatedLessonIds = lessonIds.data.map((id) => id.toLowerCase());
  if (new Set(relatedLessonIds).size !== relatedLessonIds.length) {
    return { message: 'Confira as aulas relacionadas.', saved: false };
  }

  if (relatedLessonIds.length) {
    const lessons = await db.query.learningLessons.findMany({
      columns: { id: true },
      where: and(isNull(learningLessons.archivedAt), inArray(learningLessons.id, relatedLessonIds)),
    });
    const available = new Set(lessons.map((lesson) => lesson.id));
    if (relatedLessonIds.some((id) => !available.has(id)))
      return { message: 'Uma aula relacionada não está disponível.', saved: false };
  }
  const parsed = z
    .object({
      id: z.string().uuid().optional(),
      groupKey: z
        .string()
        .trim()
        .min(1)
        .max(60)
        .regex(/^[a-z0-9-]+$/),
      groupTitle: z.string().trim().min(1).max(100),
      title: z.string().trim().min(1).max(160),
      description: z.string().trim().min(1).max(600),
      buttonLabel: z.string().trim().max(80),
      destination: z.string().trim().max(500),
      position: z.number().int().min(0).max(999),
    })
    .safeParse({
      id: rawId || undefined,
      groupKey: field(form, 'groupKey') || learningSlugFromTitle(field(form, 'groupTitle')),
      groupTitle: field(form, 'groupTitle'),
      title: field(form, 'title'),
      description: field(form, 'description'),
      buttonLabel: field(form, 'buttonLabel'),
      destination: field(form, 'destination'),
      position: wholeNumberField(field(form, 'position')),
    });
  if (!parsed.success) return { message: 'Confira o nome, grupo e texto.', saved: false };
  if (parsed.data.destination && !parsed.data.buttonLabel) {
    return {
      message: 'Dê um nome à ação do botão quando o recurso tiver um destino.',
      saved: false,
    };
  }
  if (!safeDestination(parsed.data.destination)) {
    return {
      message: 'Use uma rota desta plataforma ou um link http:// ou https://.',
      saved: false,
    };
  }
  // Group membership and position are set at creation.
  const values = {
    groupTitle: parsed.data.groupTitle,
    title: parsed.data.title,
    description: parsed.data.description,
    buttonLabel: parsed.data.buttonLabel || null,
    destination: parsed.data.destination || null,
  };
  try {
    const savedId = parsed.data.id?.toLowerCase();
    if (savedId) {
      const available = await withNodeDraftLock(
        'resource',
        savedId,
        async (tx) => {
          const resource = await tx.query.learningResources.findFirst({
            columns: { id: true, status: true },
            where: and(eq(learningResources.id, savedId), isNull(learningResources.archivedAt)),
          });
          if (!resource) return false;
          if (resource.status === 'published') {
            await saveNodeDraft('resource', savedId, { ...values, relatedLessonIds }, tx);
            return true;
          }
          await tx.update(learningResources).set(values).where(eq(learningResources.id, savedId));
          await saveNodeDraft('resource', savedId, { relatedLessonIds }, tx);
          return true;
        },
        (tx) => lockLearningCollection(tx, 'resource', null),
      );
      if (!available) return { message: 'Este recurso não está disponível.', saved: false };
    }
    const resourceId =
      savedId ??
      (await db.transaction(async (tx) => {
        await lockLearningCollection(tx, 'resource', null);
        const sameGroup = await tx.query.learningResources.findFirst({
          columns: { groupKey: true },
          where: and(
            eq(learningResources.groupTitle, parsed.data.groupTitle),
            isNull(learningResources.archivedAt),
          ),
          orderBy: [asc(learningResources.groupKey), asc(learningResources.id)],
        });
        const slug = await availableLearningSlug(tx, 'resource', null, parsed.data.title);
        const [created] = await tx
          .insert(learningResources)
          .values({
            ...values,
            groupKey: sameGroup?.groupKey ?? parsed.data.groupKey,
            position: parsed.data.position,
            slug,
            status: 'draft',
          })
          .returning({ id: learningResources.id });
        if (!created) {
          throw new Error('Resource insert did not return an ID.');
        }

        await saveNodeDraft('resource', created.id, { relatedLessonIds }, tx);
        return created.id;
      }));
    if (!resourceId) return { message: 'Não consegui guardar este recurso.', saved: false };
    revalidatePath('/admin/recursos');
    revalidatePath('/sll/recursos');
    return { message: 'Rascunho salvo. Publique quando estiver pronto.', saved: true, resourceId };
  } catch (error) {
    console.error('[learning-content] Could not save resource.', {
      editing: Boolean(parsed.data.id),
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return { message: 'Não consegui guardar. Atualize a página e tente de novo.', saved: false };
  }
}

/** Apply the draft fields and lesson links before clearing the draft. */
async function applyResourceDraft(
  tx: DbTransaction,
  resource: typeof learningResources.$inferSelect,
  data: LearningNodeDraftData | undefined,
  extra: { status: 'draft' | 'published'; archivedAt?: Date },
) {
  await tx
    .update(learningResources)
    .set({
      ...(data?.groupTitle !== undefined ? { groupTitle: data.groupTitle } : {}),
      ...(data?.title !== undefined ? { title: data.title } : {}),
      ...(data?.description !== undefined
        ? { description: data.description ?? resource.description }
        : {}),
      ...(data?.buttonLabel !== undefined ? { buttonLabel: data.buttonLabel } : {}),
      ...(data?.destination !== undefined ? { destination: data.destination } : {}),
      ...extra,
    })
    .where(eq(learningResources.id, resource.id));
  // Only publication propagates the group name to other active resources.
  if (
    extra.status === 'published' &&
    data?.groupTitle !== undefined &&
    data.groupTitle !== resource.groupTitle
  )
    await tx
      .update(learningResources)
      .set({ groupTitle: data.groupTitle })
      .where(
        and(
          eq(learningResources.groupKey, resource.groupKey),
          isNull(learningResources.archivedAt),
        ),
      );
  if (data?.relatedLessonIds) {
    await tx
      .delete(learningResourceLessons)
      .where(eq(learningResourceLessons.resourceId, resource.id));
    if (data.relatedLessonIds.length) {
      await tx
        .insert(learningResourceLessons)
        .values(data.relatedLessonIds.map((lessonId) => ({ resourceId: resource.id, lessonId })));
    }
  }
  await tx
    .delete(learningNodeDrafts)
    .where(
      and(eq(learningNodeDrafts.kind, 'resource'), eq(learningNodeDrafts.nodeId, resource.id)),
    );
}

const unavailable = {
  saved: false,
  message: 'Este recurso não está disponível. Atualize a página.',
};

function formResourceId(form: FormData) {
  const id = z.string().uuid().safeParse(form.get('id'));
  return id.success ? id.data.toLowerCase() : null;
}

/**
 * Validate and swap the resource version inside the transaction that reads the source.
 */
async function publishResource(
  id: string,
  source: 'draft' | 'history' = 'draft',
): Promise<StructureActionState> {
  return withNodeDraftLock(
    'resource',
    id,
    async (tx) => {
      const replacement =
        source === 'history' ? await readPreviousNodeVersion(tx, 'resource', id) : undefined;
      if (source === 'history' && !replacement) {
        return { saved: false, message: 'Não há versão anterior deste recurso.' };
      }

      const resource = await tx.query.learningResources.findFirst({
        where: and(eq(learningResources.id, id), isNull(learningResources.archivedAt)),
      });
      if (!resource) return unavailable;
      const draft = await getNodeDraftForUpdate(tx, 'resource', id);
      if (replacement && draft)
        return {
          saved: false,
          message: 'Descarte ou publique o rascunho antes de voltar à versão anterior.',
        };
      const data = replacement ?? draft?.data;
      const destination = data?.destination === undefined ? resource.destination : data.destination;
      const buttonLabel = data?.buttonLabel === undefined ? resource.buttonLabel : data.buttonLabel;
      if (destination && !buttonLabel?.trim())
        return {
          saved: false,
          message: 'Dê um nome à ação do botão antes de publicar o destino.',
        };
      if (destination && !safeDestination(destination))
        return { saved: false, message: 'Confira o destino do recurso e salve antes de publicar.' };
      const currentLinks = await tx.query.learningResourceLessons.findMany({
        columns: { lessonId: true },
        where: eq(learningResourceLessons.resourceId, id),
      });
      const previous = {
        groupTitle: resource.groupTitle,
        title: resource.title,
        description: resource.description,
        buttonLabel: resource.buttonLabel,
        destination: resource.destination,
        relatedLessonIds: currentLinks.map((link) => link.lessonId),
      };
      await tx
        .insert(learningNodeHistory)
        .values({ kind: 'resource', nodeId: id, data: previous })
        .onConflictDoUpdate({
          target: [learningNodeHistory.kind, learningNodeHistory.nodeId],
          set: { data: previous },
        });
      await applyResourceDraft(tx, resource, data, { status: 'published' });
      return { saved: true, message: '' };
    },
    (tx) => lockLearningCollection(tx, 'resource', null),
  );
}

export async function publishSllResource(form: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const id = formResourceId(form);
  if (!id) return unavailable;
  const result = await publishResource(id);
  if (!result.saved) return result;
  revalidateSllContent();
  revalidatePath('/admin/recursos');
  revalidatePath('/sll/recursos');
  return { saved: true, message: 'Recurso publicado. As alunas já veem esta versão.' };
}

export async function discardSllResourceDraft(form: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const id = formResourceId(form);
  if (!id) return unavailable;
  const removed = await db
    .delete(learningNodeDrafts)
    .where(and(eq(learningNodeDrafts.kind, 'resource'), eq(learningNodeDrafts.nodeId, id)))
    .returning({ nodeId: learningNodeDrafts.nodeId });
  if (!removed.length) return { saved: false, message: 'Não há rascunho para descartar.' };
  revalidatePath('/admin/recursos');
  return { saved: true, message: 'Rascunho descartado. A versão publicada continua igual.' };
}

export async function restoreSllResourceVersion(form: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const id = formResourceId(form);
  if (!id) {
    return unavailable;
  }

  const result = await publishResource(id, 'history');
  if (!result.saved) return result;
  revalidateSllContent();
  revalidatePath('/admin/recursos');
  revalidatePath('/sll/recursos');
  return { saved: true, message: 'A versão anterior do recurso voltou para as alunas.' };
}

export async function archiveSllResource(form: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const id = formResourceId(form);
  if (!id) return unavailable;
  const archived = await withNodeDraftLock(
    'resource',
    id,
    async (tx) => {
      const resource = await tx.query.learningResources.findFirst({
        where: and(eq(learningResources.id, id), isNull(learningResources.archivedAt)),
      });
      if (!resource) return false;
      // Fold pending edits into the archived resource before it can be restored.
      const draft = await getNodeDraftForUpdate(tx, 'resource', id);
      await applyResourceDraft(tx, resource, draft?.data, {
        status: 'draft',
        archivedAt: new Date(),
      });
      return true;
    },
    (tx) => lockLearningCollection(tx, 'resource', null),
  );
  if (!archived) return unavailable;
  revalidateSllContent();
  revalidatePath('/admin/recursos');
  revalidatePath('/admin/arquivados');
  revalidatePath('/sll/recursos');
  return { saved: true, message: 'Recurso arquivado. Ele fica em Itens arquivados.' };
}

/** Restore an archived resource as a draft. */
export async function restoreSllResource(form: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const id = formResourceId(form);
  if (!id) return unavailable;
  const restored = await db.transaction(async (tx) => {
    await lockLearningCollection(tx, 'resource', null);
    return tx
      .update(learningResources)
      .set({ archivedAt: null, status: 'draft' })
      .where(and(eq(learningResources.id, id), isNotNull(learningResources.archivedAt)))
      .returning({ id: learningResources.id });
  });
  if (!restored.length) return { saved: false, message: 'Este recurso não está arquivado.' };
  revalidateSllContent();
  revalidatePath('/admin/arquivados');
  revalidatePath('/admin/recursos');
  return { saved: true, message: 'Recurso restaurado como rascunho.' };
}

export async function moveSllResource(
  form: FormData,
  direction: 'up' | 'down',
): Promise<StructureActionState> {
  await requireAdmin();
  const id = formResourceId(form);
  if (!id || (direction !== 'up' && direction !== 'down')) {
    return unavailable;
  }

  const result = await db.transaction(async (tx) => {
    await lockLearningCollection(tx, 'resource', null);
    const resource = await tx.query.learningResources.findFirst({
      columns: { groupKey: true },
      where: and(eq(learningResources.id, id), isNull(learningResources.archivedAt)),
    });
    if (!resource) {
      return unavailable;
    }

    const rows = await readLearningCollection(tx, 'resource', resource.groupKey);
    const ordered = swapWithNeighbor(
      rows.map((item) => item.id),
      id,
      direction,
    );
    if (!ordered) {
      return {
        saved: false,
        message:
          direction === 'up'
            ? 'Este recurso já é o primeiro do grupo.'
            : 'Este recurso já é o último do grupo.',
      };
    }

    await writeLearningOrder(
      tx,
      'resource',
      ordered.map((item) => item.id),
    );
    return {
      saved: true,
      message: direction === 'up' ? 'Recurso movido para cima.' : 'Recurso movido para baixo.',
    };
  });
  if (!result.saved) {
    return result;
  }

  revalidateSllContent();
  revalidatePath('/admin/recursos');
  revalidatePath('/sll/recursos');
  return result;
}

/**
 * Dispatch the editor form intent and return feedback for the live region.
 */
export async function runSllResourceAction(
  _previous: EditorActionState,
  form: FormData,
): Promise<EditorActionState> {
  const intent = parseEditorIntent(form.get('intent'));
  if (!intent) return { saved: false, message: 'Atualize a página e tente de novo.' };
  try {
    const result =
      intent === 'publish'
        ? await publishSllResource(form)
        : intent === 'discard'
          ? await discardSllResourceDraft(form)
          : intent === 'restore'
            ? await restoreSllResourceVersion(form)
            : intent === 'archive'
              ? await archiveSllResource(form)
              : await moveSllResource(form, intent);
    return { ...result, intent };
  } catch (error) {
    unstable_rethrow(error);
    console.error('[learning-content] Resource editor action failed.', {
      intent,
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return { saved: false, message: 'Não consegui concluir. Atualize a página e tente de novo.' };
  }
}

export async function reorderSllResources(
  form: FormData,
): Promise<{ saved: boolean; message: string }> {
  await requireAdmin();
  const groupKey = field(form, 'groupKey');
  const order = parseLearningOrder(form);
  if (!order || !/^[a-z0-9-]{1,60}$/.test(groupKey)) {
    return { saved: false, message: 'Atualize a página e tente de novo.' };
  }

  const reordered = await db.transaction(async (tx) => {
    await lockLearningCollection(tx, 'resource', null);
    const rows = await readLearningCollection(tx, 'resource', groupKey);
    if (!matchesLearningCollection(rows, order)) {
      return false;
    }

    await writeLearningOrder(tx, 'resource', [...order]);
    return true;
  });
  if (!reordered) {
    return { saved: false, message: 'Os recursos mudaram. Atualize a página e tente de novo.' };
  }

  revalidateSllContent();
  revalidatePath('/admin/recursos');
  revalidatePath('/sll/recursos');
  return { saved: true, message: 'Nova ordem salva.' };
}
