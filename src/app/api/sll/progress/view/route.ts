import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { getStudentProducts } from '@/features/products/server/access';
import { parseProgressLocation, parseProgressPosition } from '@/features/sll/progress-rules';
import { visitForRoute } from '@/features/staff/server/impersonation';
import { recordSllLessonView, saveSllLessonPosition } from '@/features/sll/server/progress-actions';
import { hasTrustedOrigin } from '@/server/request/origin';
import { readLimitedBody, RequestBodyTooLargeError } from '@/lib/request-body';

const headers = { 'Cache-Control': 'private, no-store' };
const failure = (message: string, status: number) =>
  Response.json({ saved: false, message }, { status, headers });

/** Registrar a abertura não envia uma resposta de Server Action que altera o estado do roteador. */
export async function POST(request: Request) {
  if (!hasTrustedOrigin(request)) return failure('Pedido inválido.', 403);
  const session = await getActiveSession();
  if (!session || needsFirstPassword(session.user))
    return failure('Entre na sua conta de novo.', 401);
  // A equipe dentro da conta da aluna não muda o "continue de onde parou" dela. A tela lê o JSON
  // da resposta: o mesmo resultado neutro da ação silenciosa, sem mensagem de erro.
  if ((await visitForRoute('recordSllLessonView')).status !== 'student')
    return Response.json({ saved: false, message: '' }, { headers });
  if (!(await getStudentProducts(session.user.id)).products.includes('sll'))
    return failure('Este curso não está disponível para esta conta.', 403);
  let location;
  let position: number | undefined;
  try {
    const data = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(await readLimitedBody(request, 2048)),
    );
    location = parseProgressLocation(data?.trackId, data?.lessonId);
    if (data && Object.hasOwn(data, 'position')) {
      const parsed = parseProgressPosition(data.position);
      if (parsed === null) {
        return failure('Não foi possível salvar o ponto da aula.', 400);
      }

      position = parsed;
    }
  } catch (error) {
    return failure(
      'Não foi possível identificar esta aula.',
      error instanceof RequestBodyTooLargeError ? 413 : 400,
    );
  }
  if (!location) return failure('Não foi possível identificar esta aula.', 400);
  try {
    const result =
      position === undefined
        ? await recordSllLessonView(location.trackId, location.lessonId)
        : await saveSllLessonPosition(location.trackId, location.lessonId, position);
    return Response.json(result, { status: result.saved ? 200 : 409, headers });
  } catch {
    const message =
      position === undefined
        ? 'Não foi possível registrar a abertura da aula. Tente de novo.'
        : 'Não foi possível salvar o ponto da aula.';
    return failure(message, 503);
  }
}
