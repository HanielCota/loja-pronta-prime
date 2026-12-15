import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { db } from '@/server/db';
import { zeLessonVideo } from '@/features/ze-mauro/course';
import { contentPreviewData } from '../content-preview';
import { LEARNING_NODE_KINDS } from '../structure-types';
import {
  learningContentBlocks,
  learningLessons,
  learningNodeDrafts,
  learningNodeHistory,
  learningModules,
  learningStages,
  learningTracks,
} from '@/server/db/schema';

/** Load the editor hierarchy in catalog order. */
export async function getAdminLearningContent() {
  const [tracks, drafts, history] = await Promise.all([
    db.query.learningTracks.findMany({
      columns: {
        id: true,
        expert: true,
        kind: true,
        title: true,
        description: true,
        status: true,
        coverStorageKey: true,
        coverAlt: true,
        featured: true,
      },
      where: isNull(learningTracks.archivedAt),
      orderBy: [asc(learningTracks.position), asc(learningTracks.id)],
      with: {
        stages: {
          columns: { id: true, title: true, description: true, status: true },
          where: isNull(learningStages.archivedAt),
          orderBy: [asc(learningStages.position), asc(learningStages.id)],
          with: {
            modules: {
              columns: { id: true, title: true, description: true, status: true },
              where: isNull(learningModules.archivedAt),
              orderBy: [asc(learningModules.position), asc(learningModules.id)],
              with: {
                lessons: {
                  columns: {
                    id: true,
                    title: true,
                    description: true,
                    slug: true,
                    status: true,
                    durationMinutes: true,
                    countsTowardProgress: true,
                    relatedLessonId: true,
                  },
                  orderBy: [asc(learningLessons.position), asc(learningLessons.id)],
                  where: isNull(learningLessons.archivedAt),
                  with: {
                    blocks: {
                      columns: { id: true, kind: true, data: true },
                      orderBy: [asc(learningContentBlocks.position), asc(learningContentBlocks.id)],
                    },
                  },
                },
              },
            },
          },
        },
      },
    }),
    db.query.learningNodeDrafts.findMany({
      columns: { kind: true, nodeId: true, data: true },
      where: inArray(learningNodeDrafts.kind, LEARNING_NODE_KINDS),
    }),
    db.query.learningNodeHistory.findMany({
      columns: { kind: true, nodeId: true },
      where: inArray(learningNodeHistory.kind, LEARNING_NODE_KINDS),
    }),
  ]);

  const byKey = new Map(drafts.map((draft) => [`${draft.kind}:${draft.nodeId}`, draft.data]));
  const historyKeys = new Set(history.map((item) => `${item.kind}:${item.nodeId}`));

  // Um campo presente no rascunho vale mesmo quando é `null` (a administradora apagou o valor);
  // só a ausência (`undefined`) volta para a versão publicada.
  return tracks.map((track) => {
    const trackDraft = byKey.get(`track:${track.id}`);
    return {
      ...track,
      title: trackDraft?.title ?? track.title,
      description:
        trackDraft?.description === undefined ? track.description : trackDraft.description,
      coverStorageKey:
        trackDraft?.coverStorageKey === undefined
          ? track.coverStorageKey
          : trackDraft.coverStorageKey,
      coverAlt: trackDraft?.coverAlt === undefined ? track.coverAlt : trackDraft.coverAlt,
      hasDraft: byKey.has(`track:${track.id}`),
      hasHistory: historyKeys.has(`track:${track.id}`),
      stages: track.stages.map((stage) => {
        const stageDraft = byKey.get(`stage:${stage.id}`);
        return {
          ...stage,
          title: stageDraft?.title ?? stage.title,
          description:
            stageDraft?.description === undefined ? stage.description : stageDraft.description,
          hasDraft: byKey.has(`stage:${stage.id}`),
          hasHistory: historyKeys.has(`stage:${stage.id}`),
          modules: stage.modules.map((group) => {
            const moduleDraft = byKey.get(`module:${group.id}`);
            return {
              ...group,
              title: moduleDraft?.title ?? group.title,
              publishedTitle:
                track.expert === 'ze' && group.status === 'published' ? group.title : null,
              description:
                moduleDraft?.description === undefined
                  ? group.description
                  : moduleDraft.description,
              hasDraft: byKey.has(`module:${group.id}`),
              hasHistory: historyKeys.has(`module:${group.id}`),
              lessons: group.lessons.map((lesson) => {
                const lessonDraft = byKey.get(`lesson:${lesson.id}`);
                return {
                  ...lesson,
                  title: lessonDraft?.title ?? lesson.title,
                  description:
                    lessonDraft?.description === undefined
                      ? lesson.description
                      : lessonDraft.description,
                  durationMinutes:
                    lessonDraft?.durationMinutes === undefined
                      ? lesson.durationMinutes
                      : lessonDraft.durationMinutes,
                  countsTowardProgress:
                    lessonDraft?.countsTowardProgress ?? lesson.countsTowardProgress,
                  relatedLessonId:
                    lessonDraft?.relatedLessonId === undefined
                      ? lesson.relatedLessonId
                      : lessonDraft.relatedLessonId,
                  hasDraft: byKey.has(`lesson:${lesson.id}`),
                  videoComingSoon:
                    track.expert === 'ze' &&
                    lesson.status === 'published' &&
                    !zeLessonVideo(lesson.blocks),
                  hasHistory: historyKeys.has(`lesson:${lesson.id}`),
                  blocks: (lessonDraft?.blocks ?? lesson.blocks).map((block) => ({
                    id: block.id,
                    kind: block.kind,
                    data: contentPreviewData(block.kind, block.data),
                  })),
                };
              }),
            };
          }),
        };
      }),
    };
  });
}

/** Load the lesson, its navigation and drafts in the same module for administrative preview. */
export async function getAdminLessonPreview(id: string) {
  const moduleId = db
    .select({ id: learningLessons.moduleId })
    .from(learningLessons)
    .where(eq(learningLessons.id, id));
  const siblingIds = db
    .select({ id: learningLessons.id })
    .from(learningLessons)
    .where(and(inArray(learningLessons.moduleId, moduleId), isNull(learningLessons.archivedAt)));
  const [lesson, siblingDrafts] = await Promise.all([
    db.query.learningLessons.findFirst({
      columns: {
        id: true,
        title: true,
        description: true,
        durationMinutes: true,
        status: true,
        archivedAt: true,
      },
      where: eq(learningLessons.id, id),
      with: {
        module: {
          columns: { id: true, title: true, archivedAt: true },
          with: {
            stage: {
              columns: { title: true, archivedAt: true },
              with: { track: { columns: { title: true, archivedAt: true } } },
            },
            lessons: {
              columns: { id: true, title: true, position: true, status: true, archivedAt: true },
              where: isNull(learningLessons.archivedAt),
              orderBy: [asc(learningLessons.position), asc(learningLessons.id)],
            },
          },
        },
        blocks: {
          columns: { id: true, kind: true, data: true },
          orderBy: [asc(learningContentBlocks.position), asc(learningContentBlocks.id)],
        },
      },
    }),
    db.query.learningNodeDrafts.findMany({
      columns: { nodeId: true, data: true },
      where: and(
        eq(learningNodeDrafts.kind, 'lesson'),
        inArray(learningNodeDrafts.nodeId, siblingIds),
      ),
    }),
  ]);
  const draftsById = new Map(siblingDrafts.map((item) => [item.nodeId, item.data]));
  const draft = draftsById.get(id);
  if (
    !lesson ||
    lesson.archivedAt ||
    lesson.module.archivedAt ||
    lesson.module.stage.archivedAt ||
    lesson.module.stage.track.archivedAt
  )
    return null;
  return {
    ...lesson,
    title: draft?.title ?? lesson.title,
    description: draft?.description === undefined ? lesson.description : draft.description,
    durationMinutes:
      draft?.durationMinutes === undefined ? lesson.durationMinutes : draft.durationMinutes,
    hasDraft: Boolean(draft),
    module: {
      ...lesson.module,
      lessons: lesson.module.lessons.map((item, index) => ({
        id: item.id,
        title: draftsById.get(item.id)?.title ?? item.title,
        position: item.position,
        status: item.status,
        hasDraft: Boolean(draftsById.get(item.id)),
        current: item.id === lesson.id,
        number: index + 1,
      })),
    },
    blocks: (draft?.blocks ?? lesson.blocks).map((block) => ({
      id: block.id,
      kind: block.kind,
      data: contentPreviewData(block.kind, block.data),
    })),
  };
}

/** Lista conteúdos arquivados sem remover seus vínculos ou materiais. */
export async function getArchivedLearningContent() {
  const [tracks, stages, modules, lessons] = await Promise.all([
    db.query.learningTracks.findMany({
      columns: { id: true, title: true, kind: true, archivedAt: true },
      where: isNotNull(learningTracks.archivedAt),
      orderBy: [asc(learningTracks.title)],
    }),
    db.query.learningStages.findMany({
      columns: { id: true, title: true, trackId: true, archivedAt: true },
      where: isNotNull(learningStages.archivedAt),
      orderBy: [asc(learningStages.title)],
      with: { track: { columns: { title: true } } },
    }),
    db.query.learningModules.findMany({
      columns: { id: true, title: true, stageId: true, archivedAt: true },
      where: isNotNull(learningModules.archivedAt),
      orderBy: [asc(learningModules.title)],
      with: {
        stage: {
          columns: { title: true },
          with: { track: { columns: { title: true } } },
        },
      },
    }),
    db.query.learningLessons.findMany({
      columns: { id: true, title: true, moduleId: true, archivedAt: true },
      where: isNotNull(learningLessons.archivedAt),
      orderBy: [asc(learningLessons.title)],
      with: {
        module: {
          columns: { title: true },
          with: {
            stage: {
              columns: { title: true },
              with: { track: { columns: { title: true } } },
            },
          },
        },
      },
    }),
  ]);

  return [
    ...tracks.map((item) => ({
      id: item.id,
      title: item.title,
      kind: 'track' as const,
      parentId: null,
      trackKind: item.kind,
      context: null,
      archivedAt: item.archivedAt!,
    })),
    ...stages.map((item) => ({
      id: item.id,
      title: item.title,
      kind: 'stage' as const,
      parentId: item.trackId,
      context: item.track.title,
      archivedAt: item.archivedAt!,
    })),
    ...modules.map((item) => ({
      id: item.id,
      title: item.title,
      kind: 'module' as const,
      parentId: item.stageId,
      context: `${item.stage.track.title} · ${item.stage.title}`,
      archivedAt: item.archivedAt!,
    })),
    ...lessons.map((item) => ({
      id: item.id,
      title: item.title,
      kind: 'lesson' as const,
      parentId: item.moduleId,
      context: `${item.module.stage.track.title} · ${item.module.stage.title} · ${item.module.title}`,
      archivedAt: item.archivedAt!,
    })),
  ].toSorted((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
}
