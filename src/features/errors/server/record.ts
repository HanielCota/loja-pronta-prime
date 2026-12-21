import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { appErrors } from '@/server/db/schema';
import {
  ERROR_TEXT_LIMITS,
  clip,
  describeError,
  errorKindFor,
  fingerprintKey,
  isFrameworkSignal,
  pathOnly,
  routePattern,
  type ErrorDetails,
  type ErrorKind,
  type ErrorSource,
} from '../report';
import { consumeErrorWrite, type ErrorWriteBudget } from '../write-budget';

// Um teto por origem e por processo (ver `write-budget.ts`); no global, sobrevive ao recarregar do dev.
const globalForErrors = globalThis as unknown as { appErrorWriteBudget?: ErrorWriteBudget };

function withinBudget(source: ErrorSource, now: number): boolean {
  return consumeErrorWrite((globalForErrors.appErrorWriteBudget ??= {}), source, now);
}

type ErrorRecord = ErrorDetails & {
  source: ErrorSource;
  kind: ErrorKind;
  path: string;
  /** O molde que o Next informa; sem ele, sai do caminho. */
  route?: string | undefined;
  method?: string | undefined;
};

/**
 * Soma a ocorrência no grupo do erro (ou cria o grupo). Nunca lança: falhar ao registrar não
 * pode virar um segundo erro na tela.
 */
export async function recordError(record: ErrorRecord): Promise<void> {
  if (isFrameworkSignal(record) || !withinBudget(record.source, Date.now())) return;

  const path = pathOnly(record.path);
  const route = record.route ? pathOnly(record.route) : routePattern(path);
  const fingerprint = createHash('sha256')
    .update(fingerprintKey({ ...record, route }))
    .digest('base64url');

  try {
    await db
      .insert(appErrors)
      .values({
        fingerprint,
        source: record.source,
        kind: record.kind,
        name: clip(record.name, ERROR_TEXT_LIMITS.name),
        message: clip(record.message, ERROR_TEXT_LIMITS.message),
        stack: record.stack ? clip(record.stack, ERROR_TEXT_LIMITS.stack) : null,
        route,
        lastPath: path,
        method: record.method ? clip(record.method, 12) : null,
        lastDigest: record.digest ?? null,
      })
      .onConflictDoUpdate({
        target: appErrors.fingerprint,
        set: {
          message: sql`excluded.message`,
          stack: sql`excluded.stack`,
          lastPath: sql`excluded.last_path`,
          method: sql`excluded.method`,
          lastDigest: sql`excluded.last_digest`,
          occurrences: sql`${appErrors.occurrences} + 1`,
          lastSeenAt: sql`now()`,
          // Voltou a acontecer: o grupo resolvido reabre.
          resolvedAt: null,
          resolvedBy: null,
        },
      });
  } catch (error) {
    console.error(
      `[errors] não foi possível registrar o erro: ${error instanceof Error ? error.name : String(error)}`,
    );
  }
}

/** O que o `onRequestError` do Next entrega (ver `src/instrumentation.ts`). */
export async function recordRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routePath?: string; routeType?: string },
): Promise<void> {
  await recordError({
    ...describeError(error),
    source: 'server',
    kind: errorKindFor(context.routeType),
    path: request.path,
    route: context.routePath,
    method: request.method,
  });
}
