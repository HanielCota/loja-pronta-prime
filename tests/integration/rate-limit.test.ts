import { afterAll, expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { RATE_LIMITS_PER_MINUTE } from '@/config/auth';
import { pruneExpiredRateLimits } from '@/features/auth/server/maintenance';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { db } from '@/server/db';
import { rateLimits } from '@/server/db/schema';

afterAll(() => db.$client.end());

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
