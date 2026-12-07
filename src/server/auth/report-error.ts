import { isAPIError } from 'better-auth/api';
import { errorMetadata } from '@/lib/error-metadata';

/** Keep email addresses, passwords and raw error messages out of logs. */
export function reportAuthError(scope: string, error: unknown): void {
  const { kind, code, status } = errorMetadata(error);
  const apiCode = isAPIError(error) ? errorMetadata({ code: error.body?.code }).code : undefined;
  // Drizzle wraps PostgreSQL errors, so the SQLSTATE can live on the cause.
  const cause = error instanceof Error ? errorMetadata(error.cause) : undefined;
  console.error(`[auth] ${scope} failed.`, {
    kind,
    code: apiCode ?? code ?? cause?.code,
    status: status ?? cause?.status,
  });
}

export function reportAuthApiError(error: unknown): void {
  if (isAPIError(error) && error.statusCode < 500) {
    return;
  }

  reportAuthError('HTTP authentication endpoint', error);
}

/** Better Auth can pass provider data in its messages and arguments. */
export function logAuthLibraryError(level: string, message: unknown, ...details: unknown[]): void {
  if (level === 'error') {
    const error =
      message instanceof Error ? message : details.find((detail) => detail instanceof Error);
    reportAuthError('authentication library', error);
  }
}
