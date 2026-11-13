import { env } from '@/config/env';
import { MAX_REDIRECT_LENGTH, sanitizeRedirect } from '@/features/auth/redirect';
import { hasPasswordRecoveryLink } from '@/server/auth/password-recovery';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { reportAuthError } from '@/server/auth/report-error';
import { getClientRateLimitIdentity } from '@/server/request/client-ip';

const privateHeaders = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
// Cabe o destino codificado mais o caminho de retorno em volta dele.
const MAX_CALLBACK_LENGTH = 9 * MAX_REDIRECT_LENGTH + 128;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const destination = new URL('/redefinir-senha', env.BETTER_AUTH_URL);
  const callback = new URL(request.url).searchParams.get('callbackURL');
  if (callback && callback.length <= MAX_CALLBACK_LENGTH) {
    const requested = URL.parse(callback, destination.origin);
    if (requested?.origin === destination.origin && requested.pathname === destination.pathname) {
      const next = sanitizeRedirect(requested.searchParams.get('next') ?? undefined);
      if (next) {
        destination.searchParams.set('next', next);
      }
    }
  }

  try {
    const address = await getClientRateLimitIdentity();
    if (address && !(await consumeAttempt('openResetLinkPerIp', address))) {
      return new Response('Muitas tentativas. Aguarde um minuto e tente de novo.', {
        status: 429,
        headers: { ...privateHeaders, 'Retry-After': '60' },
      });
    }

    const { token } = await params;
    if (await hasPasswordRecoveryLink(token)) {
      destination.searchParams.set('token', token);
    } else {
      destination.searchParams.set('error', 'INVALID_TOKEN');
    }
  } catch (error) {
    reportAuthError('opening a password recovery link', error);
    return new Response('Não foi possível abrir o link agora. Tente de novo.', {
      status: 503,
      headers: privateHeaders,
    });
  }

  return new Response(null, {
    status: 303,
    headers: { ...privateHeaders, Location: destination.href },
  });
}
