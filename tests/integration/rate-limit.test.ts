import { afterAll, expect, spyOn, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { RATE_LIMITS_PER_MINUTE } from '@/config/auth';
import { pruneExpiredRateLimits } from '@/features/auth/server/maintenance';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { db } from '@/server/db';
import { rateLimits } from '@/server/db/schema';
import { env } from '@/config/env';
import { GET } from '@/app/api/auth/[...all]/route';

afterAll(() => db.$client.end());

function requestAuth(path: string, ip: string) {
  return GET(
    new Request(new URL(path, env.BETTER_AUTH_URL), {
      headers: { 'x-forwarded-for': ip },
    }),
  );
}

test('HTTP session reads share a subnet counter across concurrent requests', async () => {
  const segment = Number.parseInt(randomUUID().slice(0, 4), 16).toString(16);
  const prefix = `2001:db8:${segment}:7`;
  const identity = `${prefix}::/64`;
  const scope = 'readAuthSessionPerIp';
  const key = `auth:${scope}:${createHash('sha256').update(identity).digest('base64url')}`;
  const max = RATE_LIMITS_PER_MINUTE[scope];
  await db
    .insert(rateLimits)
    .values({ key, points: max - 1, expire: new Date(Date.now() + 60_000) });
  try {
    const results = await Promise.all([
      requestAuth('/api/auth/get-session', `192.0.2.1, ${prefix}::1`),
      requestAuth('/api/auth/get-session', `192.0.2.2, ${prefix}::2`),
    ]);
    expect(results.map((response) => response.status).toSorted()).toEqual([200, 429]);
    const blocked = results.find((response) => response.status === 429)!;
    expect(blocked.headers.get('cache-control')).toBe('no-store');
    expect(blocked.headers.get('retry-after')).toBe('60');
    expect((await requestAuth('/api/auth/get-session', `2001:db8:${segment}:8::1`)).status).toBe(
      200,
    );
    expect((await requestAuth('/api/auth/ok', `${prefix}::3`)).status).toBe(200);
    expect((await requestAuth('/api/auth/unlisted', `${prefix}::3`)).status).toBe(404);
    expect(await db.query.rateLimits.findFirst({ where: eq(rateLimits.key, key) })).toMatchObject({
      points: max,
    });
  } finally {
    await db.delete(rateLimits).where(eq(rateLimits.key, key));
  }
});

test('concurrent attempts stop at the shared threshold and an expired window starts again', async () => {
  const scope = 'loginPerEmailAndIp';
  const identity = randomUUID();
  const key = `auth:${scope}:${createHash('sha256').update(identity).digest('base64url')}`;
  const max = RATE_LIMITS_PER_MINUTE[scope];

  const outcomes = await Promise.all(
    Array.from({ length: 30 }, () => consumeAttempt(scope, identity)),
  );
  expect(outcomes.filter(Boolean)).toHaveLength(max);
  expect(await db.query.rateLimits.findFirst({ where: eq(rateLimits.key, key) })).toMatchObject({
    points: max,
  });

  await db
    .update(rateLimits)
    .set({ expire: new Date(Date.now() - 10_000) })
    .where(eq(rateLimits.key, key));
  expect(await consumeAttempt(scope, identity)).toBe(true);
  expect(await db.query.rateLimits.findFirst({ where: eq(rateLimits.key, key) })).toMatchObject({
    points: 1,
  });
});

test('a full committed window rejects a request without waiting for the counter lock', async () => {
  const scope = 'loginPerEmailAndIp';
  const identity = randomUUID();
  const key = `auth:${scope}:${createHash('sha256').update(identity).digest('base64url')}`;
  await db.insert(rateLimits).values({
    key,
    points: RATE_LIMITS_PER_MINUTE[scope],
    expire: new Date(Date.now() + 60_000),
  });
  const blocker = await db.$client.connect();
  let attempt: Promise<boolean> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await blocker.query('begin');
    await blocker.query('select key from rate_limits where key = $1 for update', [key]);
    attempt = consumeAttempt(scope, identity);
    const deadline = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('A full window waited on its row lock.')), 3000);
    });
    expect(await Promise.race([attempt, deadline])).toBe(false);
  } finally {
    clearTimeout(timeout);
    try {
      await blocker.query('rollback');
    } finally {
      blocker.release();
      await attempt;
      await db.delete(rateLimits).where(eq(rateLimits.key, key));
    }
  }
});

test('a locked shared counter denies on timeout and leaves the remaining shared attempt intact', async () => {
  const scope = 'loginPerEmailAndIp';
  const identity = randomUUID();
  const key = `auth:${scope}:${createHash('sha256').update(identity).digest('base64url')}`;
  const max = RATE_LIMITS_PER_MINUTE[scope];
  await db.insert(rateLimits).values({
    key,
    points: max - 1,
    expire: new Date(Date.now() + 60_000),
  });
  const blocker = await db.$client.connect();
  const log = spyOn(console, 'error').mockImplementation(() => {});
  try {
    await blocker.query('begin');
    await blocker.query('select key from rate_limits where key = $1 for update', [key]);
    expect(await consumeAttempt(scope, identity)).toBe(false);
    expect(log).toHaveBeenCalledWith('[rate-limit] Shared counter check failed.', {
      scope,
      decision: 'deny',
      errorKind: 'error',
      sqlState: '57014',
    });
    expect(await db.query.rateLimits.findFirst({ where: eq(rateLimits.key, key) })).toMatchObject({
      points: max - 1,
    });

    await blocker.query('commit');
    expect(await consumeAttempt(scope, identity)).toBe(true);
    expect(await consumeAttempt(scope, identity)).toBe(false);
  } finally {
    log.mockRestore();
    try {
      await blocker.query('rollback');
    } finally {
      blocker.release();
      await db.delete(rateLimits).where(eq(rateLimits.key, key));
    }
  }
});

test('maintenance skips locked counters and keeps active and recently expired windows', async () => {
  const keys = [randomUUID(), randomUUID(), randomUUID(), randomUUID()] as const;
  const [locked, , recent, active] = keys;
  await db.insert(rateLimits).values(
    keys.map((key, index) => ({
      key,
      points: 1,
      expire: sql`(statement_timestamp() at time zone 'UTC') + ${[-7200, -7200, -60, 60][index]}::int * interval '1 second'`,
    })),
  );
  const blocker = await db.$client.connect();
  let cleanup: Promise<void> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const remaining = async () =>
    new Set(
      (await db.select().from(rateLimits).where(inArray(rateLimits.key, keys))).map(
        ({ key }) => key,
      ),
    );
  try {
    await blocker.query('begin');
    await blocker.query('select key from rate_limits where key = $1 for update', [locked]);
    cleanup = pruneExpiredRateLimits();
    const deadline = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Cleanup waited on a counter row.')), 3000);
    });
    await Promise.race([cleanup, deadline]);
    expect(await remaining()).toEqual(new Set([locked, recent, active]));
    await blocker.query('rollback');
    await pruneExpiredRateLimits();
    expect(await remaining()).toEqual(new Set([recent, active]));
  } finally {
    clearTimeout(timeout);
    try {
      await blocker.query('rollback');
    } finally {
      blocker.release();
      await cleanup;
      await db.delete(rateLimits).where(inArray(rateLimits.key, keys));
    }
  }
});
