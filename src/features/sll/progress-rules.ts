export type LessonProgressRecord = {
  lessonId: string;
  lastPositionSeconds: number;
  positionVideoId?: string | null;
  completedAt: Date | null;
  lastViewedAt: Date | null;
};

export type TrackLessonRecord = { id: string; countsTowardProgress?: boolean };

export type StageProgressRecord = {
  id: string;
  title: string;
  lessons: { completed: boolean }[];
};

/**
 * A próxima etapa só abre quando a anterior tem todas as aulas concluídas. Etapa sem aula
 * que conta não é marcada como concluída, mas também não trava as seguintes: senão a aluna
 * ficaria presa numa etapa sem nada pra fazer (por exemplo, quando a última aula é arquivada).
 */
export function resolveSequentialStageAccess(stages: StageProgressRecord[]) {
  let previousComplete = true;
  let previousTitle = '';

  return stages.map((stage) => {
    const totalCount = stage.lessons.length;
    const completedCount = stage.lessons.filter((lesson) => lesson.completed).length;
    const isComplete = totalCount > 0 && completedCount === totalCount;
    const isUnlocked = previousComplete;
    const access = {
      isComplete,
      isUnlocked,
      completedCount,
      totalCount,
      lockMessage: isUnlocked ? null : `Conclua ${previousTitle} para abrir ${stage.title}.`,
    };

    if (totalCount > 0 && previousComplete) {
      // A primeira etapa pendente continua sendo o bloqueio, mesmo se há progresso nas seguintes.
      previousComplete = isComplete;
      previousTitle = stage.title;
    }
    return { stageId: stage.id, ...access };
  });
}

/**
 * Mensagem de quando ela desfaz a conclusão de uma aula. Desfazer pode fechar de novo etapas que
 * já estavam abertas (a etapa da aula deixa de estar completa): a mensagem diz isso, pra ela não
 * estranhar a etapa trancada depois.
 */
export function undoCompletionMessage(
  before: Array<{ stageId: string; title: string; isUnlocked: boolean }>,
  after: Array<{ stageId: string; isUnlocked: boolean }>,
): string {
  const lockedNow = new Set(
    after.filter((stage) => !stage.isUnlocked).map((stage) => stage.stageId),
  );
  const relocked = before.filter((stage) => stage.isUnlocked && lockedNow.has(stage.stageId));
  const done = 'A conclusão da aula foi desfeita.';
  if (!relocked.length) return done;
  const closed =
    relocked.length === 1
      ? `A etapa “${relocked[0]!.title}” fechou de novo.`
      : `${relocked.length} etapas fecharam de novo.`;
  return `${done} ${closed} Marque esta aula como concluída pra abrir outra vez.`;
}

export function isProgressId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

/** Valida identificadores recebidos do navegador antes de consultar ou gravar progresso. */
export function parseProgressLocation(trackId: unknown, lessonId: unknown) {
  if (!isProgressId(trackId) || !isProgressId(lessonId)) {
    return null;
  }

  return { trackId: trackId.toLowerCase(), lessonId: lessonId.toLowerCase() };
}

/** Posições inválidas não podem virar saltos negativos nem valores fora do vídeo. */
export function parseProgressPosition(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 86_400
    ? value
    : null;
}

export function parsePlaybackCheckpoint(position: unknown, videoId: unknown, observedAt: unknown) {
  const seconds = parseProgressPosition(position);
  if (
    seconds === null ||
    !isProgressId(videoId) ||
    typeof observedAt !== 'number' ||
    !Number.isSafeInteger(observedAt) ||
    observedAt <= 0
  ) {
    return null;
  }

  return { position: seconds, videoId: videoId.toLowerCase(), observedAt };
}

/** Soma as aulas disponíveis e escolhe um ponto de retomada sem contar conteúdo não publicado. */
export function summarizeTrackProgress(
  lessons: TrackLessonRecord[],
  progress: LessonProgressRecord[],
  currentLessonId: string | null,
) {
  const byLesson = new Map(progress.map((item) => [item.lessonId, item]));
  const items = lessons.map((lesson) => {
    const saved = byLesson.get(lesson.id);
    return {
      lessonId: lesson.id,
      completedAt: saved?.completedAt ?? null,
      lastPositionSeconds: saved?.lastPositionSeconds ?? 0,
      positionVideoId: saved?.positionVideoId ?? null,
      lastViewedAt: saved?.lastViewedAt ?? null,
    };
  });
  // A ordem é a mesma de `lessons`: não precisa procurar a aula de novo para cada item.
  const counted = items.filter((_item, index) => lessons[index]!.countsTowardProgress !== false);
  const completedCount = counted.filter((item) => item.completedAt !== null).length;
  const firstIncomplete = counted.find((item) => item.completedAt === null);
  const current = items.find((item) => item.lessonId === currentLessonId);
  const resume =
    current?.completedAt === null && current ? current : (firstIncomplete ?? items.at(-1) ?? null);

  return {
    lessons: items,
    completedCount,
    totalCount: counted.length,
    resumeLessonId: resume?.lessonId ?? null,
    resumePositionSeconds: resume?.lastPositionSeconds ?? 0,
  };
}
