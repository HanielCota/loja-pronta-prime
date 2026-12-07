import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';

const SQLSTATE = /^[0-9A-Z]{5}$/;

/** Lê só o SQLSTATE do Postgres (direto ou dentro do erro do Drizzle): a mensagem pode ter SQL ou dados da aluna. */
export function databaseErrorMetadata(
  error: unknown,
): { sqlState: string | undefined } | undefined {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  if (!(cause instanceof DatabaseError)) {
    return undefined;
  }

  const code = cause.code;
  return {
    sqlState:
      typeof code === 'string' && code.length === 5 && SQLSTATE.test(code) ? code : undefined,
  };
}
