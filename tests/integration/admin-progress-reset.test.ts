import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  logoStudio,
  session,
  staffAuditLog,
  storeBrand,
  storeOnboarding,
  stores,
  studentProducts,
  user,
} from '@/server/db/schema';

const actorId = randomUUID();
const adminSessionId = randomUUID();
mock.module('@/features/admin/server/access', () => ({
  requireAdmin: async () => ({ user: { id: actorId }, session: { id: adminSessionId } }),
}));
mock.module('next/cache', () => ({ revalidateTag: () => {}, revalidatePath: () => {} }));
const { resetStudentProgress } = await import('@/features/admin/server/account-actions');
const ids: string[] = [actorId];

beforeAll(async () => {
  await db.insert(user).values({
    id: actorId,
    email: `${actorId}@example.invalid`,
    name: 'Test Administrator',
    role: 'admin',
    mustChangePassword: false,
  });
  await db.insert(session).values({
    id: adminSessionId,
    token: randomUUID(),
    userId: actorId,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
});

afterAll(async () => {
  try {
    await db.delete(staffAuditLog).where(eq(staffAuditLog.actorId, actorId));
    await db.delete(user).where(inArray(user.id, ids));
  } finally {
    await db.$client.end();
  }
});

async function studentWithStore() {
  const id = randomUUID();
  ids.push(id);
  await db.insert(user).values({ id, email: `${id}@example.invalid`, name: 'Ana', role: 'user' });
  await db.insert(studentProducts).values({ userId: id, product: 'loja-pronta' });
  await db.insert(stores).values({ userId: id, phase: 5 });
  await db.insert(storeOnboarding).values({ userId: id, whatsapp: '11987654321' });
  await db.insert(storeBrand).values({ userId: id, name: 'Patinhas' });
  await db.insert(logoStudio).values({ userId: id, generations: 2 });
  return id;
}

function form(id: string) {
  const data = new FormData();
  data.set('id', id);
  return data;
}

const initial = { message: '', saved: false };

test('deletes only the student store progress and keeps the account and its products', async () => {
  const target = await studentWithStore();
  const other = await studentWithStore();

  const result = await resetStudentProgress(initial, form(target));
  expect(result).toEqual({
    message: 'Progresso zerado: apagamos a loja. Ao entrar, a aluna começa do início.',
    saved: true,
  });

  for (const table of [stores, storeOnboarding, storeBrand, logoStudio]) {
    expect(await db.select().from(table).where(eq(table.userId, target))).toHaveLength(0);
    expect(await db.select().from(table).where(eq(table.userId, other))).toHaveLength(1);
  }
  expect(await db.select().from(user).where(eq(user.id, target))).toHaveLength(1);
  expect(
    await db.select().from(studentProducts).where(eq(studentProducts.userId, target)),
  ).toHaveLength(1);

  const [entry] = await db
    .select()
    .from(staffAuditLog)
    .where(and(eq(staffAuditLog.actorId, actorId), eq(staffAuditLog.targetId, target)));
  expect(entry).toMatchObject({
    area: 'account',
    action: 'progress-reset',
    detail: { store: 4, lessons: 0 },
  });

  expect(await resetStudentProgress(initial, form(target))).toEqual({
    message: 'Essa aluna ainda não tinha progresso para apagar.',
    saved: true,
  });
});

test('refuses accounts that are not students', async () => {
  const id = randomUUID();
  ids.push(id);
  await db
    .insert(user)
    .values({ id, email: `${id}@example.invalid`, name: 'Admin', role: 'admin' });
  await db.insert(stores).values({ userId: id, phase: 2 });

  expect(await resetStudentProgress(initial, form(id))).toEqual({
    message: 'Só contas de aluna podem usar esta opção.',
    saved: false,
  });
  expect(await db.select().from(stores).where(eq(stores.userId, id))).toHaveLength(1);
});
