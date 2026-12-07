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

/**
 * Teto de gravações por minuto em cada processo. Se o banco cair, toda página dá erro e cada erro
 * tentaria gravar: sem teto, o registro de erros pioraria a queda.
 */
const MAX_WRITES_PER_MINUTE = 60;

const globalForErrors = globalThis as unknown as {
  appErrorWrites?: { windowStart: number; count: number };
};

function withinBudget(now: number): boolean {
  const budget = (globalForErrors.appErrorWrites ??= { windowStart: now, count: 0 });
  if (now - budget.windowStart >= 60_000) {
    budget.windowStart = now;
    budget.count = 0;
  }
  budget.count += 1;
  return budget.count <= MAX_WRITES_PER_MINUTE;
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
  if (isFrameworkSignal(record) || !withinBudget(Date.now())) return;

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
