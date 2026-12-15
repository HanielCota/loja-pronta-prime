import { redirect } from 'next/navigation';
import { isProgressId } from '../progress-rules';
import { sllJourneyLessonHref } from '../journey';
import { setSllLessonCompletion } from './progress-actions';

/**
 * "Marcar como concluída e seguir": conclui a aula e abre a próxima da jornada. Funciona sem
 * JavaScript (um formulário comum). Se não der pra salvar, ela fica na mesma aula, com o aviso.
 */
export async function continueJourneyLesson(formData: FormData) {
  const trackId = formData.get('trackId');
  const lessonId = formData.get('lessonId');
  const nextLessonId = formData.get('nextLessonId');
  if (
    typeof trackId !== 'string' ||
    typeof lessonId !== 'string' ||
    typeof nextLessonId !== 'string' ||
    !isProgressId(lessonId) ||
    !isProgressId(nextLessonId)
  ) {
    redirect('/sll/jornada');
  }

  const result = await setSllLessonCompletion(trackId, lessonId, true);
  redirect(
    result.saved
      ? sllJourneyLessonHref(nextLessonId)
      : `${sllJourneyLessonHref(lessonId)}?aviso=conclusao`,
  );
}
