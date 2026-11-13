import { createHash } from 'node:crypto';

export const VERIFY_EMAIL_PREFIX = 'verify-email:';
export const EMAIL_VERIFICATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export function emailVerificationIdentifier(token: string): string {
  const digest = createHash('sha256').update(token).digest('base64url');
  return `${VERIFY_EMAIL_PREFIX}${digest}`;
}
