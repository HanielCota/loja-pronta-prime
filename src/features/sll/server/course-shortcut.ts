import type { ExpertId } from '@/config/experts';
import { SLL_CHOOSER_STATUS, type ProductStatus } from '@/features/products/chooser';
import { getZeCourseForShortcut } from '@/features/ze-mauro/server/catalog';
import { ZE_COURSE_PATH } from '@/features/ze-mauro/course';
import { selectCourseResume } from '../course-resume';
import { sllLessonHref } from '../lesson-navigation';
import { walkSllCourseProgress } from './catalog';

function lessonShortcut(title: string, href: string, started: boolean): ProductStatus {
  return {
    caption: started ? 'Próxima aula' : 'Primeira aula',
    label: title,
    cta: started ? 'Continuar aula' : 'Começar o curso',
    href,
  };
}

export async function getCourseShortcut(expert: ExpertId): Promise<ProductStatus> {
  if (expert === 'ze') {
    const data = await getZeCourseForShortcut();
    const playableLessons = data?.playableLessons ?? [];
    const { next, started } = selectCourseResume(
      playableLessons.map(({ id, title }) => ({
        id,
        title,
        completed: data?.completed.has(id) ?? false,
      })),
    );

    if (next) {
      return lessonShortcut(next.title, `${ZE_COURSE_PATH}/aula/${next.id}`, started);
    }

    return playableLessons.length
      ? { label: 'Você concluiu as aulas disponíveis', cta: 'Ver aulas' }
      : { label: 'Aulas com o Zé Mauro em breve', cta: 'Acessar meu curso' };
  }

  let started = false;
  for await (const { kind, track } of walkSllCourseProgress()) {
    const lessons = track.stages
      .filter((stage) => stage.access?.isUnlocked)
      .flatMap((stage) => stage.modules.flatMap((module) => module.lessons))
      .filter((lesson) => lesson.countsTowardProgress)
      .map(({ id, title, completedAt, lastViewedAt }) => ({
        id,
        title,
        completed: Boolean(completedAt),
        viewed: Boolean(lastViewedAt),
      }));
    const resume = selectCourseResume(lessons, track.currentLessonId);
    started ||= resume.started;

    if (resume.next) {
      return lessonShortcut(resume.next.title, sllLessonHref(kind, resume.next.id), started);
    }
  }

  return started
    ? { label: 'Você concluiu as aulas disponíveis', cta: 'Ver aulas' }
    : SLL_CHOOSER_STATUS;
}
