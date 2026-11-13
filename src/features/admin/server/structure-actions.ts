'use server';

import { and, asc, eq, isNotNull, isNull, ne } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { revalidateSllContent } from '@/features/sll/server/content-cache';
import { z } from 'zod';
import { db } from '@/server/db';
import {
  learningContentBlocks,
  learningLessons,
  learningModules,
  learningNodeDrafts,
  learningNodeHistory,
  learningStages,
  learningTracks,
  type LearningNodeDraftData,
} from '@/server/db/schema';
import { requireAdmin } from './access';
import { swapWithNeighbor } from '../structure-rules';
import { lessonPublicationIssue } from '../publication-rules';
import {
  getNodeDraft,
  getNodeDraftForUpdate,
  readPreviousNodeVersion,
  saveNodeDraft,
  withNodeDraftLock,
  type DbTransaction,
} from './node-drafts';

import {
  availableLearningSlug,
  learningNodeTables,
  lockLearningCollection,
  matchesLearningCollection,
  nextLearningPosition,
  readLearningCollection,
  readLearningNodeParent,
  writeLearningOrder,
} from './structure-order';
import type { LearningNodeKind, LearningTrackKind, StructureActionState } from '../structure-types';

const uuidSchema = z.string().uuid();
const titleSchema = z
  .string()
  .trim()
  .min(1, 'Escreva um nome.')
  .max(160, 'Use até 160 caracteres.');
const descriptionSchema = z.string().trim().max(1200, 'Use até 1.200 caracteres.');

function stringField(data: FormData, key: string): string | null {
  const value = data.get(key);
  return typeof value === 'string' ? value : null;
}

const nodeKindSchema = z.enum(['track', 'stage', 'module', 'lesson']);
const trackKindSchema = z.enum(['welcome', 'method', 'complementary_course']);
const parentKinds = { track: null, stage: 'track', module: 'stage', lesson: 'module' } as const;

function uuidField(data: FormData, name: string) {
  const value = uuidSchema.safeParse(data.get(name));
  return value.success ? value.data.toLowerCase() : null;
}

/** Cria um nível ou edita o rascunho dele sem mover os filhos nem tocar nos materiais da aula. */
export async function saveLearningNode(
  _previous: StructureActionState,
  data: FormData,
): Promise<StructureActionState> {
  await requireAdmin();

  const kind = stringField(data, 'kind');
  const rawId = (stringField(data, 'nodeId') ?? '').toLowerCase();
  const parentId = kind === 'track' ? null : uuidField(data, 'parentId');
  const title = titleSchema.safeParse(stringField(data, 'title') ?? '');
  const description = descriptionSchema.safeParse(stringField(data, 'description') ?? '');
  const trackKind = stringField(data, 'trackKind');
  const durationText = stringField(data, 'durationMinutes') ?? '';
  const duration = durationText === '' ? null : Number(durationText);
  const countsTowardProgress = data.get('countsTowardProgress') === 'true';
  // Campo ausente (a lista nem aparece quando não há outras aulas) quer dizer "não mexeu", não
  // "remover": antes, salvar só o título apagava o vínculo em silêncio.
  const relatedLessonId = data.has('relatedLessonId')
    ? stringField(data, 'relatedLessonId')?.toLowerCase() || null
    : undefined;

  if (!['track', 'stage', 'module', 'lesson'].includes(kind ?? '')) {
    return { message: 'Escolha que tipo de conteúdo quer guardar.', saved: false };
  }
  const nodeKind = kind as LearningNodeKind;
  const editing = rawId !== '';
  if (editing && !uuidSchema.safeParse(rawId).success) {
    return { message: 'Este conteúdo não está disponível.', saved: false };
  }
  if (nodeKind !== 'track' && (!parentId || !uuidSchema.safeParse(parentId).success)) {
    return { message: 'A localização deste conteúdo não é válida.', saved: false };
  }
  if (!title.success)
    return {
      message: title.error.issues[0]?.message ?? 'Confira o nome.',
      saved: false,
      field: 'title',
    };
  if (!description.success) {
    return {
      message: description.error.issues[0]?.message ?? 'Confira a descrição.',
      saved: false,
      field: 'description',
    };
  }
  if (
    nodeKind === 'track' &&
    !['welcome', 'method', 'complementary_course'].includes(trackKind ?? '')
  ) {
    return { message: 'Escolha o tipo da trilha.', saved: false };
  }
  if (
    nodeKind === 'lesson' &&
    duration !== null &&
    (!Number.isInteger(duration) || duration < 1 || duration > 999)
  ) {
    return {
      message: 'A duração deve ser um número entre 1 e 999 minutos.',
      saved: false,
      field: 'durationMinutes',
    };
  }
  if (nodeKind === 'lesson' && relatedLessonId) {
    if (!uuidSchema.safeParse(relatedLessonId).success || relatedLessonId === rawId)
      return { message: 'Escolha outra aula relacionada.', saved: false, field: 'relatedLessonId' };
    const source = editing
      ? await db.query.learningLessons.findFirst({
          columns: { moduleId: true, relatedLessonId: true },
          where: and(eq(learningLessons.id, rawId), isNull(learningLessons.archivedAt)),
        })
      : { moduleId: parentId, relatedLessonId: null };
    // Manter o vínculo que já existe não depende da aula continuar ativa: ela pode ter sido
    // arquivada depois, e isso não pode impedir salvar outra mudança desta aula.
    const keepsCurrent = source?.relatedLessonId === relatedLessonId;
    const [sourceGroup, target] = await Promise.all([
      source?.moduleId
        ? db.query.learningModules.findFirst({
            columns: { id: true },
            where: eq(learningModules.id, source.moduleId),
            with: { stage: { columns: { trackId: true } } },
          })
        : null,
      db.query.learningLessons.findFirst({
        columns: { id: true },
        where: and(eq(learningLessons.id, relatedLessonId), isNull(learningLessons.archivedAt)),
        with: {
          module: {
            columns: { id: true },
            with: { stage: { columns: { trackId: true } } },
          },
        },
      }),
    ]);
    if (
      !keepsCurrent &&
      (!sourceGroup || !target || sourceGroup.stage.trackId !== target.module.stage.trackId)
    )
      return {
        message: 'Escolha uma aula do mesmo curso.',
        saved: false,
        field: 'relatedLessonId',
      };
  }

  if (editing) {
    const result = await withNodeDraftLock(
      nodeKind,
      rawId,
      async (tx) => {
        const table = learningNodeTables[nodeKind];
        const [current] = await tx
          .select({ status: table.status })
          .from(table)
          .where(and(eq(table.id, rawId), isNull(table.archivedAt)));
        if (!current) return { message: 'Este conteúdo não está disponível.', saved: false };
        const values = {
          title: title.data,
          description: description.data || null,
          ...(nodeKind === 'lesson'
            ? {
                durationMinutes: duration,
                countsTowardProgress,
                ...(relatedLessonId !== undefined ? { relatedLessonId } : {}),
              }
            : {}),
        };
        if (current.status === 'published') {
          await saveNodeDraft(nodeKind, rawId, values, tx);
          return { message: 'Rascunho salvo. Publique para mostrar às alunas.', saved: true };
        }
        await tx
          .update(table)
          .set({
            ...values,
            ...(nodeKind === 'track' ? { kind: trackKind as LearningTrackKind } : {}),
          })
          .where(eq(table.id, rawId));
        return { message: 'As alterações foram salvas.', saved: true };
      },
      nodeKind === 'track' ? (tx) => lockLearningCollection(tx, 'track', null) : undefined,
    );
    revalidatePath('/admin');
    return result;
  }

  try {
    const result = await db.transaction(async (tx): Promise<StructureActionState> => {
      await lockLearningCollection(tx, nodeKind, parentId);
      const parentKind = parentKinds[nodeKind];
      if (parentKind && parentId) {
        const parent = learningNodeTables[parentKind];
        const [active] = await tx
          .select({ id: parent.id })
          .from(parent)
          .where(and(eq(parent.id, parentId), isNull(parent.archivedAt)))
          .for('share');
        if (!active) {
          const message = {
            track: 'A trilha escolhida não está disponível.',
            stage: 'A etapa escolhida não está disponível.',
            module: 'O módulo escolhido não está disponível.',
          }[parentKind];
          return { message, saved: false };
        }
      }

      const slug = await availableLearningSlug(tx, nodeKind, parentId, title.data);
      const position = await nextLearningPosition(tx, nodeKind, parentId);
      const values = { title: title.data, description: description.data || null, slug, position };
      switch (nodeKind) {
        case 'track':
          await tx
            .insert(learningTracks)
            .values({ ...values, kind: trackKind as LearningTrackKind });
          break;
        case 'stage':
          await tx.insert(learningStages).values({ ...values, trackId: parentId! });
          break;
        case 'module':
          await tx.insert(learningModules).values({ ...values, stageId: parentId! });
          break;
        case 'lesson':
          await tx.insert(learningLessons).values({
            ...values,
            moduleId: parentId!,
            durationMinutes: duration,
            countsTowardProgress,
            relatedLessonId: relatedLessonId ?? null,
          });
          break;
      }

      return { message: 'O conteúdo foi adicionado.', saved: true };
    });
    if (result.saved) {
      revalidatePath('/admin');
    }

    return result;
  } catch (error) {
    console.error('[learning-content] Could not create node.', {
      kind: nodeKind,
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return { message: 'Não consegui guardar. Atualize a página e tente de novo.', saved: false };
  }
}

/** Update collection membership under the same lock used for moves and appends. */
async function changeArchiveState(
  data: FormData,
  archive: boolean,
): Promise<StructureActionState & { reason?: 'archived-ancestor' }> {
  const kind = nodeKindSchema.safeParse(data.get('kind'));
  const id = uuidField(data, 'nodeId');
  if (!kind.success || !id) {
    return { message: 'Este conteúdo não está disponível.', saved: false };
  }

  const nodeKind = kind.data;
  const outcome = await db.transaction(
    async (tx): Promise<'changed' | 'archived-ancestor' | 'unavailable'> => {
      const parentId = await readLearningNodeParent(tx, nodeKind, id);
      if (parentId === undefined) {
        return 'unavailable';
      }

      await lockLearningCollection(tx, nodeKind, parentId);
      const table = learningNodeTables[nodeKind];
      const condition = and(
        eq(table.id, id),
        archive ? isNull(table.archivedAt) : isNotNull(table.archivedAt),
      );
      if (!archive) {
        const [archived] = await tx.select({ id: table.id }).from(table).where(condition);
        if (!archived) {
          return 'unavailable';
        }

        if (await hasArchivedAncestor(tx, nodeKind, id)) {
          return 'archived-ancestor';
        }
      }

      // Restaurado volta ao fim da lista do pai; o UPDATE confere o estado de novo.
      const values = archive
        ? { archivedAt: new Date() }
        : { archivedAt: null, position: await nextLearningPosition(tx, nodeKind, parentId) };
      const rows = await tx.update(table).set(values).where(condition).returning({ id: table.id });
      return rows.length > 0 ? 'changed' : 'unavailable';
    },
  );
  if (outcome === 'archived-ancestor') {
    return {
      message: 'Restaure primeiro a trilha, etapa ou módulo de origem.',
      saved: false,
      reason: outcome,
    };
  }

  if (outcome !== 'changed') {
    return {
      message: archive
        ? 'Este conteúdo não está disponível.'
        : 'Este conteúdo não está disponível para restauração.',
      saved: false,
    };
  }

  revalidateSllContent();
  revalidatePath('/admin');
  revalidatePath('/admin/arquivados');
  return {
    message: archive
      ? 'O conteúdo foi arquivado e pode ser restaurado.'
      : 'O conteúdo foi restaurado.',
    saved: true,
  };
}

/** Restaurar não pode deixar um item ativo dentro de uma trilha, etapa ou módulo arquivado. */
async function hasArchivedAncestor(
  tx: DbTransaction,
  kind: LearningNodeKind,
  id: string,
): Promise<boolean> {
  // Trava os níveis de cima até o fim da transação: ninguém arquiva a origem no meio do caminho.
  if (kind === 'track') {
    return false;
  }

  if (kind === 'stage') {
    const [parent] = await tx
      .select({ trackArchivedAt: learningTracks.archivedAt })
      .from(learningStages)
      .innerJoin(learningTracks, eq(learningTracks.id, learningStages.trackId))
      .where(eq(learningStages.id, id))
      .for('share', { of: learningTracks });
    return !parent || parent.trackArchivedAt !== null;
  }

  if (kind === 'module') {
    const [parent] = await tx
      .select({
        stageArchivedAt: learningStages.archivedAt,
        trackArchivedAt: learningTracks.archivedAt,
      })
      .from(learningModules)
      .innerJoin(learningStages, eq(learningStages.id, learningModules.stageId))
      .innerJoin(learningTracks, eq(learningTracks.id, learningStages.trackId))
      .where(eq(learningModules.id, id))
      .for('share', { of: [learningTracks, learningStages] });
    return !parent || parent.stageArchivedAt !== null || parent.trackArchivedAt !== null;
  }

  const [parent] = await tx
    .select({
      moduleArchivedAt: learningModules.archivedAt,
      stageArchivedAt: learningStages.archivedAt,
      trackArchivedAt: learningTracks.archivedAt,
    })
    .from(learningLessons)
    .innerJoin(learningModules, eq(learningModules.id, learningLessons.moduleId))
    .innerJoin(learningStages, eq(learningStages.id, learningModules.stageId))
    .innerJoin(learningTracks, eq(learningTracks.id, learningStages.trackId))
    .where(eq(learningLessons.id, id))
    .for('share', { of: [learningTracks, learningStages, learningModules] });
  return (
    !parent ||
    parent.moduleArchivedAt !== null ||
    parent.stageArchivedAt !== null ||
    parent.trackArchivedAt !== null
  );
}

/** Arquiva sem apagar filhos e materiais; a área de itens arquivados permite restaurar. */
export async function archiveLearningNode(data: FormData): Promise<StructureActionState> {
  await requireAdmin();
  return changeArchiveState(data, true);
}

/** Restaura só o item escolhido; os níveis filhos continuam preservados como estavam. */
export async function restoreLearningNode(
  data: FormData,
): Promise<StructureActionState & { reason?: 'archived-ancestor' }> {
  await requireAdmin();
  return changeArchiveState(data, false);
}

async function readActiveTrackKind(tx: DbTransaction, id: string) {
  const [track] = await tx
    .select({ kind: learningTracks.kind })
    .from(learningTracks)
    .where(and(eq(learningTracks.id, id), isNull(learningTracks.archivedAt)));
  return track?.kind;
}

export async function moveLearningNode(data: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const kind = nodeKindSchema.safeParse(data.get('kind'));
  const id = uuidField(data, 'nodeId');
  const direction = data.get('direction');
  const parentId = uuidField(data, 'parentId');
  const failed = { message: 'Não consegui mudar a ordem deste conteúdo.', saved: false };
  if (
    !kind.success ||
    !id ||
    (direction !== 'up' && direction !== 'down') ||
    (kind.data !== 'track' && !parentId)
  ) {
    return failed;
  }

  const nodeKind = kind.data;
  const changed = await db.transaction(async (tx) => {
    await lockLearningCollection(tx, nodeKind, nodeKind === 'track' ? null : parentId);
    const trackKind = nodeKind === 'track' ? await readActiveTrackKind(tx, id) : undefined;
    if (nodeKind === 'track' && !trackKind) {
      return false;
    }

    const rows = await readLearningCollection(tx, nodeKind, parentId, trackKind);
    const reordered = swapWithNeighbor(
      rows.map((row) => row.id),
      id,
      direction,
    );
    if (!reordered) {
      return false;
    }

    await writeLearningOrder(
      tx,
      nodeKind,
      reordered.map((row) => row.id),
    );
    return true;
  });
  if (!changed) {
    return failed;
  }

  revalidateSllContent();
  revalidatePath('/admin');
  return { message: 'A ordem foi atualizada.', saved: true };
}

/** Apply a complete ordering only to the collection that contains the submitted IDs. */
export async function reorderLearningNodes(data: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const kind = nodeKindSchema.safeParse(data.get('kind'));
  const parentId = uuidField(data, 'parentId');
  const trackKind = trackKindSchema.safeParse(data.get('trackKind'));
  const ids = data.getAll('id');
  if (!kind.success || ids.length < 2 || ids.length > 500 || (kind.data !== 'track' && !parentId)) {
    return { message: 'Não consegui mudar a ordem. Atualize a página.', saved: false };
  }

  const orderedIds = new Set<string>();
  for (const id of ids) {
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) {
      return { message: 'Não consegui mudar a ordem. Atualize a página.', saved: false };
    }

    orderedIds.add(parsed.data.toLowerCase());
  }

  if (orderedIds.size !== ids.length) {
    return { message: 'Não consegui mudar a ordem. Atualize a página.', saved: false };
  }

  const nodeKind = kind.data;
  const order = [...orderedIds];
  const changed = await db.transaction(async (tx) => {
    await lockLearningCollection(tx, nodeKind, nodeKind === 'track' ? null : parentId);
    const scope =
      nodeKind === 'track'
        ? trackKind.success
          ? trackKind.data
          : await readActiveTrackKind(tx, order[0]!)
        : undefined;
    if (nodeKind === 'track' && !scope) {
      return false;
    }

    const rows = await readLearningCollection(tx, nodeKind, parentId, scope);
    if (!matchesLearningCollection(rows, orderedIds)) {
      return false;
    }

    await writeLearningOrder(tx, nodeKind, order);
    return true;
  });
  if (!changed) {
    return { message: 'A lista mudou. Atualize a página e tente de novo.', saved: false };
  }

  revalidateSllContent();
  revalidatePath('/admin');
  return { message: 'Nova ordem salva.', saved: true };
}

// A aula não tem nível filho; os outros níveis precisam de pelo menos um filho publicado.
async function publishedChildExists(
  tx: DbTransaction,
  kind: string | null,
  id: string,
): Promise<boolean> {
  if (kind === 'track')
    return Boolean(
      await tx.query.learningStages.findFirst({
        columns: { id: true },
        where: and(
          eq(learningStages.trackId, id),
          eq(learningStages.status, 'published'),
          isNull(learningStages.archivedAt),
        ),
      }),
    );
  if (kind === 'stage')
    return Boolean(
      await tx.query.learningModules.findFirst({
        columns: { id: true },
        where: and(
          eq(learningModules.stageId, id),
          eq(learningModules.status, 'published'),
          isNull(learningModules.archivedAt),
        ),
      }),
    );
  if (kind === 'module')
    return Boolean(
      await tx.query.learningLessons.findFirst({
        columns: { id: true },
        where: and(
          eq(learningLessons.moduleId, id),
          eq(learningLessons.status, 'published'),
          isNull(learningLessons.archivedAt),
        ),
      }),
    );
  return true;
}

// Uma tabela por nível; devolve as linhas alteradas (nenhuma se o item foi arquivado).
async function setNodeStatus(
  tx: DbTransaction,
  kind: string | null,
  id: string,
  status: 'draft' | 'published',
): Promise<Array<{ id: string }>> {
  if (kind === 'track')
    return tx
      .update(learningTracks)
      .set({ status })
      .where(and(eq(learningTracks.id, id), isNull(learningTracks.archivedAt)))
      .returning({ id: learningTracks.id });
  if (kind === 'stage')
    return tx
      .update(learningStages)
      .set({ status })
      .where(and(eq(learningStages.id, id), isNull(learningStages.archivedAt)))
      .returning({ id: learningStages.id });
  if (kind === 'module')
    return tx
      .update(learningModules)
      .set({ status })
      .where(and(eq(learningModules.id, id), isNull(learningModules.archivedAt)))
      .returning({ id: learningModules.id });
  return tx
    .update(learningLessons)
    .set({ status })
    .where(and(eq(learningLessons.id, id), isNull(learningLessons.archivedAt)))
    .returning({ id: learningLessons.id });
}

/** Publica um item só quando ele e o nível filho têm conteúdo pronto. */
export async function setLearningNodePublication(data: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const kind = stringField(data, 'kind');
  const id = stringField(data, 'nodeId');
  const nextStatus = stringField(data, 'status');
  if (
    !id ||
    !uuidSchema.safeParse(id).success ||
    !['track', 'stage', 'module', 'lesson'].includes(kind ?? '') ||
    !['draft', 'published'].includes(nextStatus ?? '')
  ) {
    return { message: 'Este conteúdo não está disponível.', saved: false };
  }

  const status = nextStatus as 'draft' | 'published';
  const result = await withNodeDraftLock(
    kind as LearningNodeKind,
    id,
    async (tx): Promise<StructureActionState> => {
      if (status === 'published') {
        const hasPublishedChild = await publishedChildExists(tx, kind, id);
        if (!hasPublishedChild) {
          const child = kind === 'track' ? 'etapa' : kind === 'stage' ? 'módulo' : 'aula';
          return {
            message: `Publique pelo menos um ${child} desta lista antes de publicar este nível.`,
            saved: false,
          };
        }
      }

      if (kind === 'lesson' && status === 'published') {
        const lesson = await tx.query.learningLessons.findFirst({
          columns: { id: true, title: true, description: true, archivedAt: true },
          where: and(eq(learningLessons.id, id), isNull(learningLessons.archivedAt)),
          with: {
            blocks: {
              columns: { kind: true, data: true },
              orderBy: [asc(learningContentBlocks.position)],
            },
          },
        });
        if (!lesson) return { message: 'Esta aula não está disponível.', saved: false };
        const issue = lessonPublicationIssue(
          lesson.title,
          lesson.description,
          lesson.blocks.map((block) => ({
            kind: block.kind,
            data: block.data as Record<string, unknown>,
          })),
        );
        if (issue) return { message: issue, saved: false };
      }

      // Fora do ar, a edição vai direto para a versão principal. Um rascunho que sobrasse
      // continuaria na tela do admin e voltaria a valer na próxima publicação.
      if (status === 'draft' && (await getNodeDraft(kind as LearningNodeKind, id, tx)))
        await applyNodeDraft(kind as LearningNodeKind, id, { validate: false }, tx);

      const updated = await setNodeStatus(tx, kind, id, status);
      if (!updated.length) return { message: 'Este conteúdo não está disponível.', saved: false };
      return { saved: true, message: '' };
    },
  );
  if (!result.saved) return result;
  revalidateSllContent();
  revalidatePath('/admin');
  revalidatePath('/admin/preview');
  return {
    message: status === 'published' ? 'Conteúdo publicado.' : 'Conteúdo voltou para rascunho.',
    saved: true,
  };
}

/** Escolhe o curso em destaque sem depender da posição na lista. */
export async function setFeaturedCourse(data: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const id = uuidField(data, 'nodeId');
  if (!id) {
    return { message: 'Curso inválido.', saved: false };
  }

  const featured = await db.transaction(async (tx) => {
    await lockLearningCollection(tx, 'track', null);
    const [course] = await tx
      .select({ featured: learningTracks.featured })
      .from(learningTracks)
      .where(
        and(
          eq(learningTracks.id, id),
          eq(learningTracks.kind, 'complementary_course'),
          isNull(learningTracks.archivedAt),
        ),
      );
    if (!course) {
      return null;
    }

    await tx
      .update(learningTracks)
      .set({ featured: false })
      .where(
        and(
          eq(learningTracks.kind, 'complementary_course'),
          eq(learningTracks.featured, true),
          ne(learningTracks.id, id),
        ),
      );
    const enabled = !course.featured;
    await tx.update(learningTracks).set({ featured: enabled }).where(eq(learningTracks.id, id));
    return enabled;
  });
  if (featured === null) {
    return { message: 'Curso não encontrado.', saved: false };
  }

  revalidateSllContent();
  revalidatePath('/admin');
  revalidatePath('/sll/cursos');
  return {
    saved: true,
    message: featured ? 'Curso definido como destaque.' : 'Destaque removido.',
  };
}

/** Troca a versão visível somente depois de a administradora publicar o rascunho. */
export async function publishNodeDraft(data: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const kind = stringField(data, 'kind');
  const id = stringField(data, 'nodeId');
  if (
    !id ||
    !uuidSchema.safeParse(id).success ||
    !['track', 'stage', 'module', 'lesson'].includes(kind ?? '')
  )
    return { saved: false, message: 'Conteúdo inválido.' };
  const result = await applyNodeDraft(kind as LearningNodeKind, id, { validate: true });
  if (!result.saved) return result;
  revalidateSllContent();
  revalidatePath('/admin');
  revalidatePath('/sll');
  revalidatePath('/sll/cursos');
  revalidatePath(`/sll/aula/${id}`);
  return { saved: true, message: 'Alterações publicadas para as alunas.' };
}

// Publica o rascunho de uma aula; devolve o motivo quando não dá pra publicar.
async function applyLessonDraft(
  tx: DbTransaction,
  id: string,
  data: LearningNodeDraftData,
  validate: boolean,
): Promise<StructureActionState | null> {
  const lesson = await tx.query.learningLessons.findFirst({
    columns: {
      title: true,
      description: true,
      durationMinutes: true,
      countsTowardProgress: true,
      relatedLessonId: true,
    },
    where: and(eq(learningLessons.id, id), isNull(learningLessons.archivedAt)),
    with: { blocks: { orderBy: [asc(learningContentBlocks.position)] } },
  });
  if (!lesson) return { saved: false, message: 'Aula não encontrada.' };
  const blocks = data.blocks ?? lesson.blocks;
  const issue = lessonPublicationIssue(
    data.title ?? lesson.title,
    data.description === undefined ? lesson.description : data.description,
    blocks.map((block) => ({ kind: block.kind, data: block.data as Record<string, unknown> })),
  );
  if (validate && issue) return { saved: false, message: issue };
  const previous = {
    title: lesson.title,
    description: lesson.description,
    durationMinutes: lesson.durationMinutes,
    countsTowardProgress: lesson.countsTowardProgress,
    relatedLessonId: lesson.relatedLessonId,
    blocks: lesson.blocks.map((block) => ({
      id: block.id,
      kind: block.kind,
      data: block.data,
      position: block.position,
    })),
  };
  await tx
    .insert(learningNodeHistory)
    .values({ kind: 'lesson', nodeId: id, data: previous })
    .onConflictDoUpdate({
      target: [learningNodeHistory.kind, learningNodeHistory.nodeId],
      set: { data: previous },
    });
  await tx
    .update(learningLessons)
    .set({
      title: data.title ?? lesson.title,
      description: data.description === undefined ? lesson.description : data.description,
      ...(data.durationMinutes !== undefined ? { durationMinutes: data.durationMinutes } : {}),
      ...(data.countsTowardProgress !== undefined
        ? { countsTowardProgress: data.countsTowardProgress }
        : {}),
      ...(data.relatedLessonId !== undefined ? { relatedLessonId: data.relatedLessonId } : {}),
    })
    .where(eq(learningLessons.id, id));
  if (!data.blocks) return null;
  const liveIds = new Set(lesson.blocks.map((block) => block.id));
  const nextIds = new Set(data.blocks.map((block) => block.id));
  for (const block of data.blocks) {
    if (liveIds.has(block.id)) {
      await tx
        .update(learningContentBlocks)
        .set({ data: block.data, position: block.position })
        .where(and(eq(learningContentBlocks.id, block.id), eq(learningContentBlocks.lessonId, id)));
      continue;
    }
    await tx.insert(learningContentBlocks).values({
      id: block.id,
      lessonId: id,
      kind: block.kind,
      data: block.data,
      position: block.position,
    });
  }
  for (const block of lesson.blocks) {
    if (!nextIds.has(block.id))
      await tx.delete(learningContentBlocks).where(eq(learningContentBlocks.id, block.id));
  }
  return null;
}

// Publica o rascunho de trilha, etapa ou módulo; devolve o motivo quando não dá pra publicar.
async function applyContainerDraft(
  tx: DbTransaction,
  nodeKind: Exclude<LearningNodeKind, 'lesson'>,
  id: string,
  data: LearningNodeDraftData,
): Promise<StructureActionState | null> {
  // Item arquivado não recebe publicação: ele voltaria às alunas com outro conteúdo.
  const current =
    nodeKind === 'track'
      ? await tx.query.learningTracks.findFirst({
          columns: { title: true, description: true, coverStorageKey: true, coverAlt: true },
          where: and(eq(learningTracks.id, id), isNull(learningTracks.archivedAt)),
        })
      : nodeKind === 'stage'
        ? await tx.query.learningStages.findFirst({
            columns: { title: true, description: true },
            where: and(eq(learningStages.id, id), isNull(learningStages.archivedAt)),
          })
        : await tx.query.learningModules.findFirst({
            columns: { title: true, description: true },
            where: and(eq(learningModules.id, id), isNull(learningModules.archivedAt)),
          });
  if (!current) return { saved: false, message: 'Conteúdo não encontrado.' };
  const values = {
    ...(data.title !== undefined ? { title: data.title } : {}),
    ...(data.description !== undefined ? { description: data.description } : {}),
    ...(nodeKind === 'track' && data.coverStorageKey !== undefined
      ? { coverStorageKey: data.coverStorageKey }
      : {}),
    ...(nodeKind === 'track' && data.coverAlt !== undefined ? { coverAlt: data.coverAlt } : {}),
  };
  await tx
    .insert(learningNodeHistory)
    .values({ kind: nodeKind, nodeId: id, data: current })
    .onConflictDoUpdate({
      target: [learningNodeHistory.kind, learningNodeHistory.nodeId],
      set: { data: current },
    });
  if (nodeKind === 'track') {
    await tx.update(learningTracks).set(values).where(eq(learningTracks.id, id));
    return null;
  }
  if (nodeKind === 'stage') {
    await tx.update(learningStages).set(values).where(eq(learningStages.id, id));
    return null;
  }
  await tx.update(learningModules).set(values).where(eq(learningModules.id, id));
  return null;
}

/**
 * Passa o rascunho para a versão principal e apaga o rascunho. Ao publicar, confere as regras
 * da aula; ao despublicar, só junta as edições, já que as alunas deixam de ver o item.
 *
 * Tudo acontece numa transação com o rascunho travado e relido lá dentro: um salvamento que
 * chegue no meio espera, em vez de ser apagado junto com o rascunho publicado. Com `replacement`
 * (voltar à versão anterior), os dados vêm dela e nenhum rascunho é criado: se a conferência
 * falhar, nada fica para trás.
 */
async function applyNodeDraft(
  nodeKind: LearningNodeKind,
  id: string,
  { validate, replacement }: { validate: boolean; replacement?: LearningNodeDraftData },
  executor?: DbTransaction,
): Promise<StructureActionState> {
  const apply = async (tx: DbTransaction): Promise<StructureActionState> => {
    const draft = await getNodeDraftForUpdate(tx, nodeKind, id);
    if (replacement && draft)
      return {
        saved: false,
        message: 'Descarte ou publique o rascunho antes de voltar à versão anterior.',
      };
    const data = replacement ?? draft?.data;
    if (!data) return { saved: false, message: 'Não há alterações para publicar.' };
    const failure =
      nodeKind === 'lesson'
        ? await applyLessonDraft(tx, id, data, validate)
        : await applyContainerDraft(tx, nodeKind, id, data);
    if (failure) return failure;
    if (draft)
      await tx
        .delete(learningNodeDrafts)
        .where(and(eq(learningNodeDrafts.kind, nodeKind), eq(learningNodeDrafts.nodeId, id)));
    return { saved: true, message: '' };
  };
  return executor ? apply(executor) : withNodeDraftLock(nodeKind, id, apply);
}

/** Restaura a última versão publicada, guardando a atual como a nova versão anterior. */
export async function restorePreviousNodeVersion(data: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const kind = stringField(data, 'kind');
  const id = stringField(data, 'nodeId');
  if (
    !id ||
    !uuidSchema.safeParse(id).success ||
    !['track', 'stage', 'module', 'lesson'].includes(kind ?? '')
  )
    return { saved: false, message: 'Conteúdo inválido.' };
  const nodeKind = kind as LearningNodeKind;
  const result = await withNodeDraftLock(nodeKind, id, async (tx) => {
    const replacement = await readPreviousNodeVersion(tx, nodeKind, id);
    if (!replacement) {
      return { saved: false, message: 'Não há versão anterior.' };
    }

    return applyNodeDraft(nodeKind, id, { validate: true, replacement }, tx);
  });
  if (!result.saved) return result;
  revalidateSllContent();
  revalidatePath('/admin');
  revalidatePath('/sll');
  revalidatePath('/sll/cursos');
  revalidatePath(`/sll/aula/${id}`);
  return { saved: true, message: 'Versão anterior restaurada.' };
}

export async function discardNodeDraft(data: FormData): Promise<StructureActionState> {
  await requireAdmin();
  const kind = stringField(data, 'kind');
  const id = stringField(data, 'nodeId');
  if (
    !id ||
    !uuidSchema.safeParse(id).success ||
    !['track', 'stage', 'module', 'lesson'].includes(kind ?? '')
  )
    return { saved: false, message: 'Conteúdo inválido.' };
  const removed = await db
    .delete(learningNodeDrafts)
    .where(and(eq(learningNodeDrafts.kind, kind!), eq(learningNodeDrafts.nodeId, id)))
    .returning({ nodeId: learningNodeDrafts.nodeId });
  if (!removed.length) return { saved: false, message: 'Não há rascunho para descartar.' };
  revalidatePath('/admin');
  return { saved: true, message: 'Rascunho descartado. A versão publicada continua disponível.' };
}
