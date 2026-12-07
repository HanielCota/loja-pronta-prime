import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  learningLessonProgress,
  learningLessons,
  learningModules,
  learningStages,
  learningTracks,
} from '@/server/db/schema';
import { getPublishedSllTrack } from './published-track';
import { resolveSequentialStageAccess } from '../progress-rules';
import { isPlanReferenceAvailable } from '../lesson-access';
import { hasAssistantLessonReference } from '@/features/assistant/server/plans';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function readTrackForProgress(tx: Transaction, trackId: string) {
  return tx.query.learningTracks.findFirst({
    columns: { kind: true },
    where: and(
      eq(learningTracks.id, trackId),
      eq(learningTracks.expert, 'pri'),
      eq(learningTracks.status, 'published'),
      isNull(learningTracks.archivedAt),
    ),
    with: {
      stages: {
        columns: { id: true, slug: true, title: true },
        where: and(eq(learningStages.status, 'published'), isNull(learningStages.archivedAt)),
        orderBy: [asc(learningStages.position), asc(learningStages.id)],
        with: {
          modules: {
            columns: { id: true },
            where: and(eq(learningModules.status, 'published'), isNull(learningModules.archivedAt)),
            with: {
              lessons: {
                columns: { id: true, relatedLessonId: true, countsTowardProgress: true },
                where: and(
                  eq(learningLessons.status, 'published'),
                  isNull(learningLessons.archivedAt),
                ),
              },
            },
          },
        },
      },
    },
  });
}

// Fica fora do arquivo 'use server': exportada de lá, viraria uma ação que qualquer
// navegador pode chamar. Aqui ela serve às ações de progresso e à rota de materiais.
/**
 * Quais etapas da trilha publicada estão abertas pra aluna, com o progresso gravado. Hoje todas
 * ficam abertas, em todas as trilhas. `null`: trilha fora do ar. Com `tx`, as ações de progresso
 * leem o catálogo e as conclusões dentro da transação que segura a trava do progresso.
 */
export async function getTrackStageAccess(userId: string, trackId: string, tx?: Transaction) {
  const track = await (tx ? readTrackForProgress(tx, trackId) : getPublishedSllTrack(trackId));
  if (!track) {
    return null;
  }

  const lessonIds = track.stages.flatMap((stage) =>
    stage.modules.flatMap((module) => module.lessons.map((lesson) => lesson.id)),
  );
  const completed = lessonIds.length
    ? await (tx ?? db).query.learningLessonProgress.findMany({
        columns: { lessonId: true },
        where: and(
          eq(learningLessonProgress.userId, userId),
          inArray(learningLessonProgress.lessonId, lessonIds),
          isNotNull(learningLessonProgress.completedAt),
        ),
      })
    : [];
  const completedIds = new Set(completed.map((item) => item.lessonId));
  const stages = resolveSequentialStageAccess(
    track.stages.map((stage) => ({
      id: stage.id,
      title: stage.title,
      lessons: stage.modules.flatMap((module) =>
        module.lessons
          .filter((lesson) => lesson.countsTowardProgress)
          .map((lesson) => ({ completed: completedIds.has(lesson.id) })),
      ),
    })),
  ).map((access, index) => ({
    ...access,
    title: track.stages[index]!.title,
    slug: track.stages[index]!.slug,
    relatedLessonIds: track.stages[index]!.modules.flatMap((module) =>
      module.lessons.map((lesson) => lesson.relatedLessonId),
    ),
    // Nenhuma etapa tranca mais (nem a do Método): a mesma regra da leitura do progresso.
    isUnlocked: true,
    lockMessage: null,
  }));
  return { kind: track.kind, stages };
}

/** A published plan can grant access to a specific lesson within a locked stage. */
export async function getLessonLockMessage(
  userId: string,
  trackId: string,
  stageId: string,
  lessonId: string,
) {
  const track = await getTrackStageAccess(userId, trackId);
  return getLessonLockMessageForTrack(userId, track, stageId, lessonId);
}

/** Reuse the stage access already loaded by the caller, including for material lists. */
export async function getLessonLockMessageForTrack(
  userId: string,
  track: Awaited<ReturnType<typeof getTrackStageAccess>>,
  stageId: string,
  lessonId: string,
  tx?: Transaction,
) {
  if (!track) {
    return 'Esta aula não está disponível.';
  }

  const access = track.stages.find((stage) => stage.stageId === stageId);
  if (!access) {
    return 'Esta aula não está disponível.';
  }

  if (
    track.kind !== 'method' ||
    access.isUnlocked ||
    isPlanReferenceAvailable(track.stages, lessonId) ||
    (await hasAssistantLessonReference(userId, lessonId, tx))
  ) {
    return null;
  }

  return access.lockMessage ?? 'Conclua a etapa anterior para abrir esta aula.';
}
