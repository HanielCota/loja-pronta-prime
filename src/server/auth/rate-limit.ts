import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { RATE_LIMITS_LONG, RATE_LIMITS_PER_MINUTE } from '@/config/auth';
import { db } from '@/server/db';
import { countMemoryAttempt, type MemoryAttempt } from '@/lib/rate-limit-memory';

const MINUTE_SECONDS = 60;
const CLEANUP_INTERVAL_MS = 5 * 60_000;
/** Limit memory use during a database outage, even with many distinct identities. */
const MEMORY_MAX_ENTRIES = 10_000;

type RateLimitScope = keyof typeof RATE_LIMITS_PER_MINUTE | keyof typeof RATE_LIMITS_LONG;

function limitFor(scope: RateLimitScope): { max: number; windowSeconds: number } {
  if (scope in RATE_LIMITS_LONG) {
    return RATE_LIMITS_LONG[scope as keyof typeof RATE_LIMITS_LONG];
  }

  return {
    max: RATE_LIMITS_PER_MINUTE[scope as keyof typeof RATE_LIMITS_PER_MINUTE],
    windowSeconds: MINUTE_SECONDS,
  };
}

/**
 * PostgreSQL serializes attempts on the same key. Stop rewriting the row once the current window
 * is full, and restart at one when it expires.
 */
async function countInDatabase(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const result = await db.execute<{ points: number }>(sql`
    insert into rate_limits (key, points, expire)
    values (${key}, 1, now() + make_interval(secs => ${windowSeconds}))
    on conflict (key) do update set
      points = case when rate_limits.expire is null or rate_limits.expire <= now()
        then 1 else rate_limits.points + 1 end,
      expire = case when rate_limits.expire is null or rate_limits.expire <= now()
        then excluded.expire else rate_limits.expire end
    where rate_limits.expire is null or rate_limits.expire <= now() or rate_limits.points < ${max}
    returning points
  `);
  const now = Date.now();
  if (now >= (globalForLimits.authRateLimitNextCleanup ?? 0)) {
    globalForLimits.authRateLimitNextCleanup = now + CLEANUP_INTERVAL_MS;
    void db
      .execute(sql`delete from rate_limits where expire < now() - interval '1 hour'`)
      .catch((error: unknown) => {
        console.warn('[rate-limit] Expired counter cleanup failed.', {
          errorKind: error instanceof Error ? error.name : typeof error,
        });
      });
  }

  return result.rows.length === 1;
}

// Share process-local limits and the cleanup schedule across development reloads.
const globalForLimits = globalThis as unknown as {
  authRateLimitMemory?: Map<string, MemoryAttempt>;
  authRateLimitNextCleanup?: number;
};

function countInMemory(key: string, windowSeconds: number): number {
  const memory = (globalForLimits.authRateLimitMemory ??= new Map());
  return countMemoryAttempt(memory, key, windowSeconds, MEMORY_MAX_ENTRIES, Date.now());
}

/** Count an attempt against the given identity and report whether it is within the limit. */
export async function consumeAttempt(scope: RateLimitScope, identity: string): Promise<boolean> {
  // Hash identities before storing them because they can include an email address.
  const key = `auth:${scope}:${createHash('sha256').update(identity).digest('base64url')}`;

  const { max, windowSeconds } = limitFor(scope);
  try {
    return await countInDatabase(key, max, windowSeconds);
  } catch (error) {
    console.error('[rate-limit] Database unavailable. Using process-local limits.', {
      scope,
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return countInMemory(key, windowSeconds) <= max;
  }
}

/**
 * Return the first exceeded scope, leaving later counters untouched. Put narrower scopes first so
 * a source rejected by the email-and-IP limit cannot also exhaust the account-wide limit.
 */
export async function consumeAttempts(
  checks: readonly (readonly [RateLimitScope, string | undefined])[],
): Promise<RateLimitScope | undefined> {
  for (const [scope, identity] of checks) {
    if (identity === undefined) {
      continue;
    }

    if (!(await consumeAttempt(scope, identity))) {
      return scope;
    }
  }

  return undefined;
}
