import { authHref } from '@/features/auth/links';
import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { SELLBRIDGE_BUSY_HREF } from '@/features/sellbridge/catalog-links';
import {
  bridgeToken,
  createSellBridgeCode,
  findLojaProntaPurchase,
  sellBridgeConnection,
  sellBridgeStartPath,
} from '@/features/sellbridge/server/loja-pronta-bridge';
import { consumeAttempt } from '@/server/auth/rate-limit';

export async function GET(request: Request) {
  const connection = sellBridgeConnection();
  const query = new URL(request.url).searchParams;
  const state = bridgeToken.safeParse(query.get('state'));
  const challenge = bridgeToken.safeParse(query.get('challenge'));
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

  if (!connection || !state.success || !challenge.success) {
    return new Response(null, { status: 400, headers });
  }

  const callback = new URL('/api/auth/loja-pronta/callback', connection.origin);
  callback.searchParams.set('state', state.data);
  const session = await getActiveSession();

  if (!session || needsFirstPassword(session.user)) {
    // Start with a fresh challenge after login, even if first access or password recovery takes longer.
    const location = authHref(session ? '/primeiro-acesso' : '/entrar', sellBridgeStartPath);
    return new Response(null, { status: 303, headers: { ...headers, Location: location } });
  }

  if (
    !session.session.impersonatedBy &&
    !(await consumeAttempt('sellBridgeAuthorizePerUser', session.user.id))
  ) {
    // Voltar sem código faria a SellBridge dizer que ela não tem o benefício. Quem só clicou
    // várias vezes volta pro painel com o aviso de esperar um minuto.
    return new Response(null, {
      status: 303,
      headers: { ...headers, Location: SELLBRIDGE_BUSY_HREF },
    });
  }

  if (
    session.session.impersonatedBy ||
    !(await findLojaProntaPurchase(session.user.id, session.session.id))
  ) {
    return new Response(null, { status: 303, headers: { ...headers, Location: callback.href } });
  }

  const code = await createSellBridgeCode(session.user.id, session.session.id, challenge.data);
  callback.searchParams.set('code', code);
  return new Response(null, { status: 303, headers: { ...headers, Location: callback.href } });
}
