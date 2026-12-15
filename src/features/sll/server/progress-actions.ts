// Sem 'use server': as funções "Authorized" confiam no chamador e não podem virar ações públicas.
// As ações que o navegador chama ficam em `./actions.ts`.
import { runAsStudent } from '@/features/staff/server/impersonation';
import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { refresh } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import { requireProductAction } from '@/features/products/server/access';
import { db } from '@/server/db';
import {
  learningContentBlocks,
  learningLessonProgress,
  learningLessons,
  learningModules,
  learningStages,
  learningTracks,
  learningTrackProgress,
  learningVideoVariants,
} from '@/server/db/schema';
import { expertContentData } from '../experience';
import { pandaPlaybackVideoId } from '../panda-video';
import {
  parsePlaybackCheckpoint,
  parseProgressLocation,
  undoCompletionMessage,
} from '../progress-rules';
import { getLessonLockMessageForTrack, getTrackStageAccess } from './stage-lock';
import { currentProgressAccount, type ProgressActor } from './progress-access';

export type SllProgressActionResult = { saved: boolean; message: string; completed?: boolean };

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ProgressLocation = NonNullable<ReturnType<typeof parseProgressLocation>>;
type PlaybackCheckpoint = NonNullable<ReturnType<typeof parsePlaybackCheckpoint>>;
type ProgressChange =
  | { kind: 'view' }
  | { kind: 'position'; checkpoint: PlaybackCheckpoint }
  | { kind: 'complete' }
  | { kind: 'undo' };
type ProgressOutcome = SllProgressActionResult & { nextStageId?: string };

const unavailable = 'Esta aula não está disponível.';
const positionNotSaved = 'Não foi possível salvar o ponto da aula.';

/** Confere a trilha publicada inteira antes de gravar qualquer progresso. */
async function findPublishedLesson(tx: Transaction, location: ProgressLocation) {
  const [lesson] = await tx
    .select({ stageId: learningStages.id, trackKind: learningTracks.kind })
    .from(learningLessons)
    .innerJoin(learningModules, eq(learningLessons.moduleId, learningModules.id))
    .innerJoin(learningStages, eq(learningModules.stageId, learningStages.id))
    .innerJoin(learningTracks, eq(learningStages.trackId, learningTracks.id))
    .where(
      and(
        eq(learningLessons.id, location.lessonId),
        eq(learningTracks.id, location.trackId),
        eq(learningTracks.expert, 'pri'),
        eq(learningTracks.status, 'published'),
        eq(learningStages.status, 'published'),
        eq(learningModules.status, 'published'),
        eq(learningLessons.status, 'published'),
        isNull(learningTracks.archivedAt),
        isNull(learningStages.archivedAt),
        isNull(learningModules.archivedAt),
        isNull(learningLessons.archivedAt),
      ),
    )
    .for('share');
  return lesson;
}

async function primaryPlaybackVideoId(tx: Transaction, lessonId: string) {
  const [block] = await tx
    .select({ data: learningContentBlocks.data, videoId: learningVideoVariants.publishedVideoId })
    .from(learningContentBlocks)
    .leftJoin(
      learningVideoVariants,
      and(
        eq(learningVideoVariants.blockId, learningContentBlocks.id),
        eq(learningVideoVariants.expert, 'pri'),
      ),
    )
    .where(
      and(eq(learningContentBlocks.lessonId, lessonId), eq(learningContentBlocks.kind, 'video')),
    )
    .orderBy(asc(learningContentBlocks.position), asc(learningContentBlocks.id))
    .limit(1);

  return block
    ? pandaPlaybackVideoId(expertContentData('video', block.data, 'pri', block.videoId))
    : null;
}

/** Guarda o ponto do vídeo para a aluna continuar de onde parou. */
async function writePlaybackPosition(
  tx: Transaction,
  userId: string,
  lessonId: string,
  checkpoint: PlaybackCheckpoint,
): Promise<ProgressOutcome> {
  const videoId = await primaryPlaybackVideoId(tx, lessonId);
  if (checkpoint.videoId !== videoId) {
    return { saved: false, message: 'O vídeo desta aula mudou. Atualize a página.' };
  }

  const now = new Date();
  const observedAt = new Date(Math.min(checkpoint.observedAt, now.getTime()));
  const position = {
    lastPositionSeconds: checkpoint.position,
    positionVideoId: videoId,
    positionObservedAt: observedAt,
  };

  // A pause or page exit can reach the server before an earlier background request.
  // Compare the observation inside the upsert so delayed requests cannot move it backwards.
  // Só abrir a aula muda a aula atual: o ponto do vídeo não mexe no "continue de onde parou".
  await tx
    .insert(learningLessonProgress)
    .values({ userId, lessonId, ...position })
    .onConflictDoUpdate({
      target: [learningLessonProgress.userId, learningLessonProgress.lessonId],
      set: { ...position, updatedAt: now },
      setWhere: sql`${learningLessonProgress.completedAt} is null and (
        ${learningLessonProgress.positionObservedAt} is null
        or ${learningLessonProgress.positionObservedAt} < excluded.position_observed_at
      )`,
    });

  return { saved: true, message: '' };
}

/** Registra a aula aberta ou concluída sem apagar a posição ou a conclusão já salvas. */
async function writeLessonActivity(
  tx: Transaction,
  userId: string,
  { trackId, lessonId }: ProgressLocation,
  kind: 'view' | 'complete',
  now: Date,
) {
  if (kind === 'complete') {
    await tx
      .insert(learningLessonProgress)
      .values({
        userId,
        lessonId,
        lastPositionSeconds: 0,
        positionObservedAt: now,
        completedAt: now,
        lastViewedAt: now,
      })
      .onConflictDoUpdate({
        target: [learningLessonProgress.userId, learningLessonProgress.lessonId],
        set: {
          lastPositionSeconds: 0,
          positionVideoId: null,
          positionObservedAt: now,
          completedAt: sql`coalesce(${learningLessonProgress.completedAt}, excluded.completed_at)`,
          lastViewedAt: now,
          updatedAt: now,
        },
      });
  } else {
    await tx
      .insert(learningLessonProgress)
      .values({ userId, lessonId, lastViewedAt: now })
      .onConflictDoUpdate({
        target: [learningLessonProgress.userId, learningLessonProgress.lessonId],
        set: { lastViewedAt: now, updatedAt: now },
      });
  }

  await tx
    .insert(learningTrackProgress)
    .values({ userId, trackId, currentLessonId: lessonId, lastAccessedAt: now })
    .onConflictDoUpdate({
      target: [learningTrackProgress.userId, learningTrackProgress.trackId],
      set: { currentLessonId: lessonId, lastAccessedAt: now, updatedAt: now },
    });
}

async function changeProgress(
  actor: ProgressActor,
  location: ProgressLocation,
  change: ProgressChange,
): Promise<ProgressOutcome> {
  const { trackId, lessonId } = location;
  const { userId } = actor;
  return db.transaction(async (tx) => {
    // Completing or undoing one lesson can change access to another lesson in the same track.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`sll-progress:${userId}:${trackId}`}, 0))`,
    );
    // Confere conta, sessão e acesso ao curso de novo, já com a trava: o acesso pode ter caído.
    if (!(await currentProgressAccount(tx, actor, 'pri'))) {
      return {
        saved: false,
        message: change.kind === 'position' ? positionNotSaved : unavailable,
      };
    }

    const lesson = await findPublishedLesson(tx, location);
    if (!lesson) {
      return {
        saved: false,
        message: change.kind === 'position' ? positionNotSaved : unavailable,
      };
    }

    // Só o Método tranca etapas: nas outras trilhas, nada fecha.
    const stageAccess =
      lesson.trackKind === 'method' ? await getTrackStageAccess(userId, trackId, tx) : null;
    if (lesson.trackKind === 'method') {
      const lockMessage = await getLessonLockMessageForTrack(
        userId,
        stageAccess,
        lesson.stageId,
        lessonId,
        tx,
      );
      if (lockMessage) {
        return { saved: false, message: lockMessage };
      }
    }

    if (change.kind === 'position') {
      return writePlaybackPosition(tx, userId, lessonId, change.checkpoint);
    }

    const now = new Date();
    const progressKey = and(
      eq(learningLessonProgress.userId, userId),
      eq(learningLessonProgress.lessonId, lessonId),
    );
    if (change.kind === 'undo') {
      // Marca a observação: um ponto do vídeo enviado antes de desfazer não volta a valer.
      const undone = await tx
        .update(learningLessonProgress)
        .set({ completedAt: null, positionObservedAt: now, updatedAt: now })
        .where(and(progressKey, isNotNull(learningLessonProgress.completedAt)))
        .returning({ lessonId: learningLessonProgress.lessonId });
      const after =
        stageAccess && undone.length ? await getTrackStageAccess(userId, trackId, tx) : null;
      return {
        saved: true,
        message: undoCompletionMessage(stageAccess?.stages ?? [], after?.stages ?? []),
        completed: false,
      };
    }

    const previous =
      stageAccess && change.kind === 'complete'
        ? await tx.query.learningLessonProgress.findFirst({
            columns: { completedAt: true },
            where: progressKey,
          })
        : undefined;
    await writeLessonActivity(tx, userId, location, change.kind, now);
    if (change.kind !== 'complete') {
      // O painel consulta o progresso ao abrir. Revalidar a renderização durante a troca de aula
      // pode aplicar a resposta da aula anterior depois de uma navegação ou do botão Voltar.
      return { saved: true, message: '' };
    }

    const completed = {
      saved: true,
      message: 'A aula foi marcada como concluída.',
      completed: true,
    };
    if (!stageAccess || previous?.completedAt) {
      return completed;
    }

    const access = await getTrackStageAccess(userId, trackId, tx);
    const currentIndex =
      access?.stages.findIndex((stage) => stage.stageId === lesson.stageId) ?? -1;
    if (currentIndex < 0 || !access?.stages[currentIndex]?.isComplete) {
      return completed;
    }

    const nextStage = access.stages[currentIndex + 1];
    if (nextStage?.isUnlocked && nextStage.totalCount > 0) {
      return { ...completed, nextStageId: nextStage.stageId };
    }

    return {
      ...completed,
      message: nextStage
        ? 'A aula foi marcada como concluída. A etapa foi concluída. A próxima etapa ainda está em preparação.'
        : 'A aula foi marcada como concluída. Você concluiu a última etapa do Método SLL.',
    };
  });
}

/** Persist a view for a student whose product access was checked by the caller. */
export function recordAuthorizedSllLessonView(actor: ProgressActor, location: ProgressLocation) {
  return changeProgress(actor, location, { kind: 'view' });
}

/** Persist a playback checkpoint for a student whose product access was checked by the caller. */
export function saveAuthorizedSllLessonPosition(
  actor: ProgressActor,
  location: ProgressLocation,
  checkpoint: PlaybackCheckpoint,
) {
  return changeProgress(actor, location, { kind: 'position', checkpoint });
}

/** Registra a aula aberta sem apagar a posição ou a conclusão já salvas. */
export async function recordSllLessonView(
  trackId: string,
  lessonId: string,
): Promise<SllProgressActionResult> {
  return runAsStudent(
    'recordSllLessonView',
    async () => {
      const { userId, session } = await requireProductAction('sll');
      const location = parseProgressLocation(trackId, lessonId);
      if (!location) {
        return { saved: false, message: unavailable };
      }

      return recordAuthorizedSllLessonView({ userId, sessionId: session.session.id }, location);
    },
    { saved: false, message: '' },
  );
}

/** Guarda o ponto do vídeo para a aluna continuar de onde parou. */
export async function saveSllLessonPosition(
  trackId: string,
  lessonId: string,
  rawPositionSeconds: number,
  rawVideoId: string,
  rawObservedAt: number,
): Promise<SllProgressActionResult> {
  return runAsStudent(
    'saveSllLessonPosition',
    async () => {
      const { userId, session } = await requireProductAction('sll');
      const location = parseProgressLocation(trackId, lessonId);
      const checkpoint = parsePlaybackCheckpoint(rawPositionSeconds, rawVideoId, rawObservedAt);
      if (!location || !checkpoint) {
        return { saved: false, message: positionNotSaved };
      }

      return saveAuthorizedSllLessonPosition(
        { userId, sessionId: session.session.id },
        location,
        checkpoint,
      );
    },
    { saved: false, message: '' },
  );
}

/** Atualiza a conclusão da aula sem apagar o restante do progresso salvo. */
export async function setSllLessonCompletion(
  trackId: string,
  lessonId: string,
  completed: boolean,
  // A jornada nova abre a próxima aula dela; só a tela antiga muda de etapa ao fechar uma.
  options: { openNextStage?: boolean } = {},
): Promise<SllProgressActionResult> {
  return runAsStudent('setSllLessonCompletion', async () => {
    const { userId, session } = await requireProductAction('sll');
    // A ação pode ser chamada diretamente: tipos TypeScript não validam o pedido recebido.
    if (typeof completed !== 'boolean') {
      return { saved: false, message: 'Não foi possível salvar a conclusão da aula.' };
    }

    const location = parseProgressLocation(trackId, lessonId);
    if (!location) {
      return { saved: false, message: unavailable };
    }

    const { nextStageId, ...result } = await changeProgress(
      { userId, sessionId: session.session.id },
      location,
      {
        kind: completed ? 'complete' : 'undo',
      },
    );
    if (result.saved) {
      // refresh() atualiza só as telas de quem concluiu, depois de gravar. revalidatePath('/sll')
      // expirava, a cada aula concluída por qualquer aluna, o cache de conteúdo lido por todas.
      refresh();
    }

    if (nextStageId && options.openNextStage !== false) {
      redirect(`/sll/metodo/etapa/${nextStageId}`);
    }

    return result;
  });
}

/** Define se a aula está concluída e informa o resultado à aluna. */
export async function setSllLessonCompletionForm(
  previous: SllProgressActionResult,
  formData: FormData,
): Promise<SllProgressActionResult> {
  return runAsStudent('setSllLessonCompletionForm', async () => {
    const trackId = formData.get('trackId');
    const lessonId = formData.get('lessonId');
    const completedValue = formData.get('completed');
    if (
      typeof trackId !== 'string' ||
      typeof lessonId !== 'string' ||
      (completedValue !== 'true' && completedValue !== 'false')
    ) {
      return { saved: false, message: 'Não foi possível identificar esta aula.' };
    }

    try {
      const result = await setSllLessonCompletion(trackId, lessonId, completedValue === 'true');
      // Uma falha não deve apagar a conclusão que já estava visível antes do envio.
      return result.saved
        ? result
        : {
            ...result,
            ...(previous.completed !== undefined ? { completed: previous.completed } : {}),
          };
    } catch (error) {
      // Redirecionamentos de acesso continuam valendo; só falhas operacionais viram mensagem.
      unstable_rethrow(error);
      console.error('[sll] Could not save lesson completion.', {
        completed: completedValue === 'true',
        errorKind: error instanceof Error ? error.name : typeof error,
      });
      return {
        saved: false,
        message: 'Não foi possível salvar a conclusão. Tente novamente.',
        ...(previous.completed !== undefined ? { completed: previous.completed } : {}),
      };
    }
  });
}
