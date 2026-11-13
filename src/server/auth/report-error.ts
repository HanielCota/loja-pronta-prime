import { isAPIError } from 'better-auth/api';

/** Keep email addresses, passwords and raw error messages out of logs. */
export function reportAuthError(scope: string, error: unknown): void {
  const code = isAPIError(error) ? error.body?.code : undefined;
  const kind = error instanceof Error ? error.name : typeof error;
  console.error(`[auth] ${scope} failed (${code ?? kind}).`);
}
