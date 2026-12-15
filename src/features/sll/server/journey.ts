import { cache } from 'react';
import { buildSllJourney, type SllJourneySourceLesson } from '../journey';
import { getFirstSllPublishedTrack } from './catalog';

type LoadedTrack = NonNullable<Awaited<ReturnType<typeof getFirstSllPublishedTrack>>>;

function sourceLessons(track: LoadedTrack | null, stageSlug?: string): SllJourneySourceLesson[] {
  if (!track) return [];
  return track.stages
    .filter((stage) => !stageSlug || stage.slug === stageSlug)
    .flatMap((stage) =>
      stage.modules.flatMap((module) =>
        module.lessons.map((lesson) => ({
          id: lesson.id,
          slug: lesson.slug,
          title: lesson.title,
          durationMinutes: lesson.durationMinutes,
          completed: lesson.completedAt !== null,
          viewed: lesson.lastViewedAt !== null,
        })),
      ),
    );
}

/**
 * A jornada da aluna logada: as aulas da Etapa 1 e os vídeos do antigo "Comece aqui", com o
 * progresso que ela já tem. Nada é copiado: a conclusão continua nas mesmas aulas.
 */
export const getSllJourney = cache(async () => {
  const [method, welcome] = await Promise.all([
    getFirstSllPublishedTrack('method'),
    getFirstSllPublishedTrack('welcome'),
  ]);
  return {
    journey: buildSllJourney([...sourceLessons(method, 'etapa-1'), ...sourceLessons(welcome)]),
    method,
    welcome,
  };
});
