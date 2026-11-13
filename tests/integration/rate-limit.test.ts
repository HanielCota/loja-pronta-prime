import { afterAll, expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { RATE_LIMITS_PER_MINUTE } from '@/config/auth';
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
