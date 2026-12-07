import { createHash } from 'node:crypto';
import { RATE_LIMITS_LONG, RATE_LIMITS_PER_MINUTE } from '@/config/auth';
import { db } from '@/server/db';
import { queryWithDeadline } from '@/server/db/deadline';
import { databaseErrorMetadata } from '@/server/db/error';
import { errorMetadata } from '@/lib/error-metadata';
import { countMemoryAttempt, type MemoryAttempt } from '@/lib/rate-limit-memory';

const MINUTE_SECONDS = 60;
const FALLBACK_LOG_INTERVAL_MS = 60_000;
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
 * Skip the write and row lock for committed, full windows. The conflict handler still serializes
 * requests that race for the last point and checks the clock again after acquiring the lock.
 */
async function countInDatabase(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const result = await queryWithDeadline(db.$client, {
    text: `
    insert into rate_limits (key, points, expire)
    select $1, 1, (clock_timestamp() at time zone 'UTC') + make_interval(secs => $3)
    where not exists (
      select 1 from rate_limits
      where key = $1 and points >= $2 and expire > (clock_timestamp() at time zone 'UTC')
    )
    on conflict (key) do update set
      (points, expire) = (
        with checked as materialized (
          select clock_timestamp() at time zone 'UTC' as at
        )
        select case when expired then 1 else rate_limits.points + 1 end,
          case when expired then at + make_interval(secs => $3)
            else rate_limits.expire end
        from checked
        cross join lateral (
          select rate_limits.expire is null or rate_limits.expire <= at as expired
        ) as window_state
      )
    where rate_limits.expire is null or rate_limits.expire <= (clock_timestamp() at time zone 'UTC')
      or rate_limits.points < $2
    returning points
    `,
    values: [key, max, windowSeconds],
  });

  return result.rows.length === 1;
}

// Share process-local limits and log throttling across development reloads.
const globalForLimits = globalThis as unknown as {
  authRateLimitMemory?: Map<string, MemoryAttempt>;
  authRateLimitNextFallbackLog?: number;
};

function countInMemory(key: string, windowSeconds: number, now: number): number {
  const memory = (globalForLimits.authRateLimitMemory ??= new Map());
  return countMemoryAttempt(memory, key, windowSeconds, MEMORY_MAX_ENTRIES, now);
}

/** Count an attempt against the given identity and report whether it is within the limit. */
export async function consumeAttempt(scope: RateLimitScope, identity: string): Promise<boolean> {
  // Hash identities before storing them because they can include an email address.
  const key = `auth:${scope}:${createHash('sha256').update(identity).digest('base64url')}`;

  const { max, windowSeconds } = limitFor(scope);
  try {
    return await countInDatabase(key, max, windowSeconds);
  } catch (error) {
    const database = databaseErrorMetadata(error);
    const denied =
      database?.sqlState === '57014' ||
      database?.sqlState === '55P03' ||
      (error instanceof Error && error.message === 'Query read timeout');
    const now = Date.now();
    if (now >= (globalForLimits.authRateLimitNextFallbackLog ?? 0)) {
      globalForLimits.authRateLimitNextFallbackLog = now + FALLBACK_LOG_INTERVAL_MS;
      console.error('[rate-limit] Shared counter check failed.', {
        scope,
        decision: denied ? 'deny' : 'process-local',
        errorKind: errorMetadata(error).kind,
        ...database,
      });
    }

    if (denied) {
      return false;
    }

    return countInMemory(key, windowSeconds, now) <= max;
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
