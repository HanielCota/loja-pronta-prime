import { afterAll, beforeAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { session, user, userPresence } from '@/server/db/schema';
import { recordPresence } from '@/features/presence/server/record';
import { PRESENCE_REFRESH_MS } from '@/features/presence/presence';

// Brasília (UTC−3) previously shifted timestamps by three hours. Refresh must be timezone-independent.
process.env.TZ = 'America/Sao_Paulo';

const studentId = randomUUID();
const sessionId = randomUUID();
const lastSeen = async () =>
  (
    await db
      .select({ path: userPresence.path, lastSeenAt: userPresence.lastSeenAt })
      .from(userPresence)
      .where(eq(userPresence.userId, studentId))
  )[0]!;
const record = (path: string) =>
  recordPresence({ userId: studentId, sessionId, path, device: {}, userAgent: null });

beforeAll(async () => {
  await db.insert(user).values({
    id: studentId,
    name: 'Presence refresh fixture',
    email: `${studentId}@example.invalid`,
    role: 'user',
    mustChangePassword: false,
  });
  await db.insert(session).values({
    id: sessionId,
    userId: studentId,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + 60 * 60 * 1_000),
  });
});
afterAll(async () => {
  await db.delete(user).where(eq(user.id, studentId));
  await db.$client.end();
});

test('the same page only refreshes after the previous write crosses the interval', async () => {
  await record('/sll');
  const first = await lastSeen();

  await Bun.sleep(20);
  await record('/sll');
  expect((await lastSeen()).lastSeenAt.getTime()).toBe(first.lastSeenAt.getTime());

  // Age the row using the database clock so the next heartbeat refreshes it.
  await db
    .update(userPresence)
    .set({
      lastSeenAt: sql`now() - make_interval(secs => ${PRESENCE_REFRESH_MS / 1000 + 5})`,
    })
    .where(eq(userPresence.userId, studentId));
  const stale = await lastSeen();
  await record('/sll');
  const refreshed = await lastSeen();
  expect(refreshed.lastSeenAt.getTime()).toBeGreaterThan(stale.lastSeenAt.getTime());
  expect(Math.abs(refreshed.lastSeenAt.getTime() - Date.now())).toBeLessThan(10_000);
});

test('a page change refreshes immediately', async () => {
  await record('/sll');
  await record('/perfil');
  expect((await lastSeen()).path).toBe('/perfil');
});

test('a blocked heartbeat expires without changing presence and the next report can write', async () => {
  await record('/sll');
  const before = await lastSeen();
  const blocker = await db.$client.connect();
  try {
    await blocker.query('begin');
    await blocker.query('select user_id from user_presence where user_id = $1 for update', [
      studentId,
    ]);
    const failure = await record('/perfil').catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: '57014' });
    expect(await lastSeen()).toEqual(before);
    await blocker.query('commit');
    expect(await record('/perfil')).toBe('accepted');
    expect((await lastSeen()).path).toBe('/perfil');
  } finally {
    try {
      await blocker.query('rollback');
    } finally {
      blocker.release();
    }
  }
});

test('the heartbeat stores a canonical page without private path segments', async () => {
  expect(await record('/sll/cursos/private-slug')).toBe('accepted');
  expect((await lastSeen()).path).toBe('/sll/cursos/curso');

  expect(await record('/unknown/private-value')).toBe('accepted');
  expect((await lastSeen()).path).toBe('/');
});

test('presence cannot overwrite a newer row even when the page differs', async () => {
  await db
    .update(userPresence)
    .set({
      path: '/perfil',
      lastSeenAt: sql`(statement_timestamp() at time zone 'UTC') + interval '10 seconds'`,
    })
    .where(eq(userPresence.userId, studentId));
  const latest = await lastSeen();
  expect(await record('/sll')).toBe('accepted');
  expect(await lastSeen()).toEqual(latest);
});

test('device strings rejected by JSONB do not prevent a valid heartbeat', async () => {
  await db.delete(userPresence).where(eq(userPresence.userId, studentId));
  expect(
    await recordPresence({
      userId: studentId,
      sessionId,
      path: '/sll',
      device: { model: 'invalid\u0000\uD800' },
      userAgent: null,
    }),
  ).toBe('accepted');
  const row = await db.query.userPresence.findFirst({ where: eq(userPresence.userId, studentId) });
  expect(row).toMatchObject({ path: '/sll', device: null });
});

test('an invalid device report preserves the latest valid device details', async () => {
  await db
    .update(userPresence)
    .set({ path: '/perfil', device: { model: 'Test device' } })
    .where(eq(userPresence.userId, studentId));
  expect(
    await recordPresence({
      userId: studentId,
      sessionId,
      path: '/sll',
      device: null,
      userAgent: null,
    }),
  ).toBe('accepted');
  const row = await db.query.userPresence.findFirst({ where: eq(userPresence.userId, studentId) });
  expect(row).toMatchObject({ path: '/sll', device: { model: 'Test device' } });
});
