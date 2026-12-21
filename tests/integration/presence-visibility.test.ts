import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { env } from '@/config/env';
import { db } from '@/server/db';
import { hiddenUserPresence, session, user, userPresence } from '@/server/db/schema';
import { ONLINE_WINDOW_MS } from '@/features/presence/presence';
import { rejectionMessage } from '../support/rejection';

const ownerId = randomUUID();
const studentId = randomUUID();
const sessionId = randomUUID();
const visibleId = randomUUID();
const studentEmail = `${studentId}@example.invalid`;
const ownerEmail = `${ownerId}-owner@example.invalid`;
// Os donos vêm da configuração; o objeto do env é lido a cada conferência.
env.PLATFORM_OWNER_EMAILS = ownerEmail;
let viewer = { id: ownerId, email: ownerEmail, emailVerified: true, role: 'admin' };
mock.module('@/features/admin/server/access', () => ({
  requireAdmin: async () => ({ user: viewer }),
  requireStaff: async () => {
    const roles = viewer.role.split(',').map((role) => role.trim());
    const staff = roles.includes('admin') ? 'admin' : roles.includes('support') ? 'support' : null;
    if (!staff) throw new Error('not-found');
    return { user: viewer, staff };
  },
}));
mock.module('next/navigation', () => ({
  unstable_rethrow: () => {},
  notFound: () => {
    throw new Error('not-found');
  },
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
mock.module('next/cache', () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
  unstable_cache: (read: (...args: unknown[]) => unknown) => read,
}));
const { changePresenceVisibility } =
  await import('@/features/admin/server/presence-visibility-actions');
const { getHiddenPresenceAccounts } = await import('@/features/admin/server/presence-visibility');
const { countOnlineStudents, getOnlineStudents, getLastPresence, ONLINE_LIST_LIMIT } =
  await import('@/features/admin/server/online');
const { getAdminDashboard, getOnlineCount } = await import('@/features/admin/server/actions');
const { recordPresence } = await import('@/features/presence/server/record');

beforeAll(async () => {
  await db.insert(user).values([
    { id: ownerId, name: 'Owner fixture', email: `${ownerId}@example.invalid`, role: 'admin' },
    {
      id: studentId,
      name: 'Hidden fixture',
      email: studentEmail,
      role: 'user',
      mustChangePassword: false,
    },
    { id: visibleId, name: 'Visible fixture', email: `${visibleId}@example.invalid`, role: 'user' },
  ]);
  await db.insert(session).values({
    id: sessionId,
    userId: studentId,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + 60 * 60 * 1_000),
  });
  await db.insert(userPresence).values([
    { userId: studentId, path: '/sll', lastSeenAt: new Date() },
    { userId: visibleId, path: '/loja-pronta', lastSeenAt: new Date() },
  ]);
});
afterAll(async () => {
  await db.delete(user).where(inArray(user.id, [ownerId, studentId, visibleId]));
  await db.$client.end();
});
const form = (visibility: string, email = studentEmail) => {
  const data = new FormData();
  data.set('email', email);
  data.set('visibility', visibility);
  return data;
};

test('hiding persists across heartbeats and removes presence from every admin surface until restored', async () => {
  const originalCount = await getOnlineCount();
  expect((await getOnlineStudents()).rows.some((row) => row.userId === studentId)).toBe(true);
  expect(await rejectionMessage(changePresenceVisibility(form('hidden')))).toContain(
    'redirect:/admin/online?visibility=saved',
  );
  expect(await rejectionMessage(changePresenceVisibility(form('hidden')))).toContain(
    'redirect:/admin/online?visibility=saved',
  );
  expect((await getHiddenPresenceAccounts()).some((row) => row.id === studentId)).toBe(true);
  expect(
    await recordPresence({
      userId: studentId,
      sessionId,
      path: '/sll/plano',
      userAgent: null,
      device: {},
    }),
  ).toBe('accepted');
  for (const account of [
    viewer,
    { id: ownerId, email: 'another-admin@example.invalid', emailVerified: true, role: 'admin' },
    { id: ownerId, email: ownerEmail, emailVerified: false, role: 'admin' },
  ]) {
    viewer = account;
    const { rows } = await getOnlineStudents();
    expect(rows.some((row) => row.userId === studentId)).toBe(false);
    expect(rows.some((row) => row.userId === visibleId)).toBe(true);
    expect(await getOnlineCount()).toBe(originalCount - 1);
    expect((await getLastPresence(studentId)).presence).toBeNull();
  }
  expect(await rejectionMessage(getHiddenPresenceAccounts())).toContain('not-found');
  expect(await rejectionMessage(changePresenceVisibility(form('visible')))).toContain('not-found');
  expect(
    await db.select().from(hiddenUserPresence).where(eq(hiddenUserPresence.userId, studentId)),
  ).toHaveLength(1);
  viewer = { id: ownerId, email: ownerEmail, emailVerified: true, role: 'user' };
  expect(await rejectionMessage(changePresenceVisibility(form('visible')))).toContain('not-found');
  viewer = { id: ownerId, email: ownerEmail, emailVerified: true, role: 'admin' };
  expect(await rejectionMessage(changePresenceVisibility(form('visible')))).toContain(
    'redirect:/admin/online?visibility=saved',
  );
  expect((await getOnlineStudents()).rows.some((row) => row.userId === studentId)).toBe(true);
  expect(await getOnlineCount()).toBe(originalCount);
  expect((await getLastPresence(studentId)).presence?.userId).toBe(studentId);
});

test('invalid input and unknown accounts cannot change visibility', async () => {
  expect(await rejectionMessage(changePresenceVisibility(form('hidden', 'invalid')))).toContain(
    'redirect:/admin/online?visibility=invalid',
  );
  expect(await rejectionMessage(changePresenceVisibility(form('unexpected')))).toContain(
    'redirect:/admin/online?visibility=invalid',
  );
  expect(
    await rejectionMessage(
      changePresenceVisibility(form('hidden', `${randomUUID()}@example.invalid`)),
    ),
  ).toContain('redirect:/admin/online?visibility=missing');
  expect(
    await db.select().from(hiddenUserPresence).where(eq(hiddenUserPresence.userId, studentId)),
  ).toHaveLength(0);
});

test('legacy presence paths are masked and never sent to the lesson ID lookup', async () => {
  const path = `/sll/aula/${'-'.repeat(36)}`;
  await db.update(userPresence).set({ path }).where(eq(userPresence.userId, studentId));
  const { rows } = await getOnlineStudents();
  expect(rows.find((row) => row.userId === studentId)).toMatchObject({
    page: 'Página não identificada',
    lessonTitle: null,
  });
  expect((await getLastPresence(studentId)).presence).toMatchObject({
    page: 'Página não identificada',
    lessonTitle: null,
  });
});

test('the online window includes both boundaries and excludes future reports', async () => {
  const now = new Date();
  const cutoff = new Date(now.getTime() - ONLINE_WINDOW_MS);
  await db
    .update(userPresence)
    .set({ lastSeenAt: cutoff })
    .where(eq(userPresence.userId, studentId));
  await db.update(userPresence).set({ lastSeenAt: now }).where(eq(userPresence.userId, visibleId));
  expect(await countOnlineStudents(now)).toBe(2);

  await db
    .update(userPresence)
    .set({ lastSeenAt: new Date(cutoff.getTime() - 1) })
    .where(eq(userPresence.userId, studentId));
  await db
    .update(userPresence)
    .set({ lastSeenAt: new Date(now.getTime() + 30_000) })
    .where(eq(userPresence.userId, visibleId));
  expect(await countOnlineStudents(now)).toBe(0);
  expect(await getOnlineStudents()).toMatchObject({ rows: [], total: 0 });
});

test('the capped online list includes the uncapped total and excludes hidden accounts', async () => {
  const ids = Array.from({ length: ONLINE_LIST_LIMIT + 2 }, () => randomUUID()).toSorted();
  const lastSeenAt = new Date(Date.now() - 1_000);
  try {
    await db
      .insert(user)
      .values(ids.map((id) => ({ id, email: `${id}@example.invalid`, name: 'Online fixture' })));
    await db
      .insert(userPresence)
      .values(ids.map((userId) => ({ userId, lastSeenAt, path: '/perfil' })));
    await db.insert(hiddenUserPresence).values({ userId: ids[0]! });

    const { rows, total } = await getOnlineStudents();
    expect(rows.map((row) => row.userId)).toEqual(ids.slice(1, ONLINE_LIST_LIMIT + 1));
    expect(total).toBe(ONLINE_LIST_LIMIT + 1);

    const { online, onlineTotal } = await getAdminDashboard();
    expect(online.map((row) => row.userId)).toEqual(ids.slice(1, 7));
    expect(onlineTotal).toBe(total);
  } finally {
    await db.delete(user).where(inArray(user.id, ids));
  }
});
