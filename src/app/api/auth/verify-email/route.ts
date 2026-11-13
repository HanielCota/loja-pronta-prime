import { env } from '@/config/env';
import { emailVerificationResultHref } from '@/features/auth/links';
import { sanitizeRedirect } from '@/features/auth/redirect';
import { EMAIL_VERIFICATION_TOKEN_PATTERN } from '@/server/auth/email-verification-token';

const privateHeaders = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

export function GET(request: Request): Response {
  const params = new URL(request.url).searchParams;
  const oldCallback = sanitizeRedirect(params.get('callbackURL') ?? undefined);
  const oldDestination = oldCallback
    ? new URL(oldCallback, env.BETTER_AUTH_URL).searchParams.get('next')
    : null;
  const next = sanitizeRedirect(params.get('next') ?? oldDestination ?? undefined);
  const token = params.get('token');
  let target = emailVerificationResultHref(false, next);
  if (token && EMAIL_VERIFICATION_TOKEN_PATTERN.test(token)) {
    target = `/confirmar-email?${new URLSearchParams({ token, ...(next ? { next } : {}) })}`;
  }

  return new Response(null, {
    status: 303,
    headers: { ...privateHeaders, Location: new URL(target, env.BETTER_AUTH_URL).href },
  });
}
