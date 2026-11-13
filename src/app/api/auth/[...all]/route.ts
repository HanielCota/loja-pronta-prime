import { auth } from '@/server/auth/auth';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { getClientRateLimitIdentity } from '@/server/request/client-ip';

const noStore = { 'Cache-Control': 'no-store' };
const SESSION_PATH = '/api/auth/get-session';
const HEALTH_PATH = '/api/auth/ok';

/**
 * Só a leitura da sessão e a checagem de saúde do Better Auth ficam abertas por HTTP; o resto passa
 * pelas Server Actions. A leitura da sessão usa o limite compartilhado no banco, que vale entre
 * réplicas e respeita os proxies confiáveis.
 */
async function handle(request: Request) {
  const path = new URL(request.url).pathname;
  if (path !== SESSION_PATH && path !== HEALTH_PATH) {
    return new Response(null, { status: 404, headers: noStore });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, {
      status: 405,
      headers: { ...noStore, Allow: 'GET, HEAD' },
    });
  }

  if (path === SESSION_PATH) {
    const identity = (await getClientRateLimitIdentity(request.headers)) ?? 'unknown-source';
    if (!(await consumeAttempt('readAuthSessionPerIp', identity))) {
      return Response.json(
        { message: 'Muitas tentativas. Aguarde um minuto e tente de novo.' },
        {
          status: 429,
          headers: { ...noStore, 'Retry-After': '60', 'X-Retry-After': '60' },
        },
      );
    }
  }

  if (request.method === 'HEAD') {
    const response = await auth.handler(
      new Request(request.url, { headers: request.headers, signal: request.signal }),
    );
    void response.body?.cancel().catch(() => {});
    return new Response(null, { status: response.status, headers: response.headers });
  }

  return auth.handler(request);
}

export { handle as GET, handle as POST };
