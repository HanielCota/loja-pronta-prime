import { env } from '@/config/env';
import { EMAIL_CONFIRMED_REASON } from '@/features/auth/login-reason';
import { sanitizeRedirect } from '@/features/auth/redirect';
import { confirmAccountEmail } from '@/server/auth/email-verification';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { reportAuthError } from '@/server/auth/report-error';
import { getClientIp } from '@/server/request/client-ip';

const privateHeaders = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const login = new URL('/entrar', env.BETTER_AUTH_URL);
  const oldCallback = sanitizeRedirect(params.get('callbackURL') ?? undefined);
  const oldDestination = oldCallback ? new URL(oldCallback, login).searchParams.get('next') : null;
  const next = sanitizeRedirect(params.get('next') ?? oldDestination ?? undefined);
  if (next) {
    login.searchParams.set('next', next);
  }

  try {
    const ip = await getClientIp();
    if (ip && !(await consumeAttempt('verifyEmailPerIp', ip))) {
      return new Response('Muitas tentativas. Aguarde um minuto e tente de novo.', {
        status: 429,
        headers: { ...privateHeaders, 'Retry-After': '60' },
      });
    }

    const confirmed = await confirmAccountEmail(params.get('token') ?? '');
    if (confirmed) {
      login.searchParams.set('motivo', EMAIL_CONFIRMED_REASON);
    } else {
      login.searchParams.set('error', 'INVALID_TOKEN');
    }
  } catch (error) {
    reportAuthError('email confirmation', error);
    return new Response('Não foi possível confirmar o email agora. Tente de novo.', {
      status: 503,
      headers: privateHeaders,
    });
  }

  return new Response(null, { status: 303, headers: { ...privateHeaders, Location: login.href } });
}
