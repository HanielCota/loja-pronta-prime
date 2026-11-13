import { createHash } from 'node:crypto';

export const RESET_PASSWORD_PREFIX = 'reset-password:';
export const HASHED_RESET_PASSWORD_PREFIX = `${RESET_PASSWORD_PREFIX}sha256:`;

export const PASSWORD_RESET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function passwordResetIdentifier(token: string): string {
  const digest = createHash('sha256').update(token).digest('base64url');
  return `${HASHED_RESET_PASSWORD_PREFIX}${digest}`;
}
