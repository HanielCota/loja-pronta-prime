import { redirect, unstable_rethrow } from 'next/navigation';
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

  let saved = false;
  try {
    // Sem mudar de etapa: com as aulas abertas, qualquer aula pode fechar a Etapa 1, e a aluna
    // iria parar no Plano de vendas no meio da jornada.
    saved = (await setSllLessonCompletion(trackId, lessonId, true, { openNextStage: false })).saved;
  } catch (error) {
    // Redirecionamentos de acesso continuam valendo; uma falha do banco vira o aviso na aula.
    unstable_rethrow(error);
    console.error('[sll] Could not continue the journey lesson.', {
      errorKind: error instanceof Error ? error.name : typeof error,
    });
  }

  redirect(
    saved
      ? sllJourneyLessonHref(nextLessonId)
      : `${sllJourneyLessonHref(lessonId)}?aviso=conclusao`,
  );
}
