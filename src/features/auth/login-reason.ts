import type { AuthErrorCode } from './error-codes';

/** Reasons that other parts of the application can pass to sign-in in `?motivo=`. */
const LOGIN_REASONS: Record<string, AuthErrorCode> = {
  'sessao-expirada': 'session_expired',
  'conta-desativada': 'account_disabled',
};

/** Error codes accepted from current and earlier email confirmation links. */
const VERIFICATION_ERRORS = new Set([
  'TOKEN_EXPIRED',
  'INVALID_TOKEN',
  'USER_NOT_FOUND',
  'INVALID_USER',
]);

/** Resolve the notice displayed before the first sign-in attempt. */
export function parseLoginReason(
  reason: string | undefined,
  linkError?: string,
): AuthErrorCode | undefined {
  if (linkError && VERIFICATION_ERRORS.has(linkError)) {
    return 'verification_link_invalid';
  }

  if (reason && Object.hasOwn(LOGIN_REASONS, reason)) {
    return LOGIN_REASONS[reason];
  }

  return undefined;
}

/** Successful email confirmation (`?motivo=email-confirmado`). */
export const EMAIL_CONFIRMED_REASON = 'email-confirmado';
