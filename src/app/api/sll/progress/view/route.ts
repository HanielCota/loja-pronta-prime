import { asRecord } from '@/lib/as-record';
import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { readProductAccess } from '@/features/products/server/access';
import { parsePlaybackCheckpoint, parseProgressLocation } from '@/features/sll/progress-rules';
import { visitForRoute } from '@/features/staff/server/impersonation';
import {
  recordAuthorizedSllLessonView,
  saveAuthorizedSllLessonPosition,
} from '@/features/sll/server/progress-actions';
import { hasTrustedOrigin } from '@/server/request/origin';
import { readLimitedBody, RequestBodyTooLargeError } from '@/lib/request-body';

const headers = { 'Cache-Control': 'private, no-store' };
const failure = (message: string, status: number) =>
  Response.json({ saved: false, message }, { status, headers });

/** Registrar a abertura não envia uma resposta de Server Action que altera o estado do roteador. */
export async function POST(request: Request) {
  if (!hasTrustedOrigin(request)) {
    return failure('Pedido inválido.', 403);
  }

  let checkpoint: ReturnType<typeof parsePlaybackCheckpoint> = null;
  try {
    const session = await getActiveSession();
    if (!session || needsFirstPassword(session.user)) {
      return failure('Entre na sua conta de novo.', 401);
    }

    // A equipe dentro da conta da aluna não muda o "continue de onde parou" dela. A tela lê o JSON
    // da resposta: o mesmo resultado neutro da ação silenciosa, sem mensagem de erro.
    if ((await visitForRoute('recordSllLessonView')).status !== 'student') {
      return Response.json({ saved: false, message: '' }, { headers });
    }

    if (!(await readProductAccess('sll'))) {
      return failure('Este curso não está disponível para esta conta.', 403);
    }

    let location;
    try {
      // Corpo que não é objeto fica sem campos: a aula não é encontrada, como antes.
      const data = asRecord(
        JSON.parse(
          new TextDecoder('utf-8', { fatal: true }).decode(await readLimitedBody(request, 2048)),
        ) as unknown,
      );
      location = parseProgressLocation(data.trackId, data.lessonId);
      if (Object.hasOwn(data, 'position')) {
        checkpoint = parsePlaybackCheckpoint(data.position, data.videoId, data.observedAt);
        if (!checkpoint) {
          return failure('Não foi possível salvar o ponto da aula.', 400);
        }
      }
    } catch (error) {
      return failure(
        'Não foi possível identificar esta aula.',
        error instanceof RequestBodyTooLargeError ? 413 : 400,
      );
    }

    if (!location) {
      return failure('Não foi possível identificar esta aula.', 400);
    }

    // A rota já conferiu a sessão e o curso; a gravação confere tudo de novo dentro da trava.
    const actor = { userId: session.user.id, sessionId: session.session.id };
    const result = checkpoint
      ? await saveAuthorizedSllLessonPosition(actor, location, checkpoint)
      : await recordAuthorizedSllLessonView(actor, location);
    return Response.json(result, { status: result.saved ? 200 : 409, headers });
  } catch (error) {
    console.error('[sll] Could not record lesson progress.', {
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    const message = checkpoint
      ? 'Não foi possível salvar o ponto da aula.'
      : 'Não foi possível registrar a abertura da aula. Tente de novo.';
    return failure(message, 503);
  }
}
