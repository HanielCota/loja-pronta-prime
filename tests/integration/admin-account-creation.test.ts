import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { auth } from '@/server/auth/auth';
import * as authEmails from '@/server/auth/emails';
import { completePasswordRecovery } from '@/server/auth/password-recovery';
import { db } from '@/server/db';
import {
  account,
  manualProductGrants,
  productAccessEvents,
  session,
  studentProducts,
  supportImpersonationLog,
  user,
  verification,
} from '@/server/db/schema';
import { rejection } from '../support/rejection';

const actorId = randomUUID();
const adminSessionId = randomUUID();
const deliverInvitation = mock(async (_message: { to: string; url: string }) => {});
mock.module('@/server/auth/emails', () => ({
  ...authEmails,
  sendPasswordResetEmail: deliverInvitation,
}));
mock.module('@/features/admin/server/access', () => ({
  requireAdmin: async () => ({ user: { id: actorId }, session: { id: adminSessionId } }),
}));
mock.module('next/cache', () => ({ revalidateTag: () => {}, revalidatePath: () => {} }));
mock.module('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
const {
  createAccount,
  saveAccount,
  setAccountBlocked,
  endAccountSessions,
  resetStudentPassword,
  generateStudentTemporaryPassword,
} = await import('@/features/admin/server/account-actions');
const emails: string[] = [];

beforeAll(async () => {
  const email = `${actorId}@example.invalid`;
  emails.push(email);
  await db.insert(user).values({
    id: actorId,
    email,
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
    await db.delete(user).where(inArray(user.email, emails));
  } finally {
    await db.$client.end();
  }
});

test('changing the account email revokes all previously issued password reset links', async () => {
  const id = randomUUID();
  const oldEmail = `${id}@example.invalid`;
  const newEmail = `${randomUUID()}@example.invalid`;
  emails.push(oldEmail, newEmail);
  await db.insert(user).values({ id, email: oldEmail, name: 'Test Student', role: 'user' });
  const reset = `reset-password:${randomUUID()}`;
  const invitation = `reset-password:${randomUUID()}`;
  const expiresAt = new Date(Date.now() + 60_000);
  await db.insert(verification).values([
    { id: randomUUID(), identifier: reset, value: id, expiresAt },
    { id: `hotmart-first-access:${id}`, identifier: invitation, value: id, expiresAt },
  ]);

  const form = new FormData();
  form.set('id', id);
  form.set('name', 'Test Student');
  form.set('email', newEmail);
  form.set('role', 'student');
  form.set('mustChangePassword', 'no');
  expect(await saveAccount({ message: '', saved: false }, form)).toMatchObject({ saved: true });
  expect(await db.query.user.findFirst({ where: eq(user.id, id) })).toMatchObject({
    email: newEmail,
  });
  expect(await db.query.verification.findMany({ where: eq(verification.value, id) })).toEqual([]);
});

test('rejects account creation after session revocation and allows the same email to retry', async () => {
  const email = `${randomUUID()}@example.invalid`;
  emails.push(email);
  const password = 'Isolated-test-password!';
  const form = new FormData();
  form.set('name', 'Test Student');
  form.set('email', email);
  form.set('role', 'student');
  form.set('access', 'password');
  form.set('password', password);
  form.append('products', 'sll');
  form.set('termMode-sll', 'until');
  form.set('termDate-sll', '2090-01-01');

  await db.delete(session).where(eq(session.id, adminSessionId));
  try {
    expect(await createAccount({ attempt: 0 }, form)).toMatchObject({
      errors: { form: 'Seu acesso mudou. Entre novamente para continuar.' },
    });
    expect(await db.query.user.findFirst({ where: eq(user.email, email) })).toBeUndefined();
  } finally {
    await db.insert(session).values({
      id: adminSessionId,
      token: randomUUID(),
      userId: actorId,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
  }

  const result = await rejection(createAccount({ attempt: 1 }, form));
  const student = await db.query.user.findFirst({ where: eq(user.email, email) });
  if (!student) {
    throw new Error('The retried account was not created.');
  }

  expect(result).toMatchObject({ message: `redirect:/admin/contas/${student.id}?criada=senha` });
  expect(student).toMatchObject({ role: 'user', emailVerified: true, mustChangePassword: true });
  expect(await db.query.account.findFirst({ where: eq(account.userId, student.id) })).toMatchObject(
    { providerId: 'credential', accountId: student.id },
  );
  expect(
    await db.query.studentProducts.findFirst({ where: eq(studentProducts.userId, student.id) }),
  ).toMatchObject({ product: 'sll' });
  expect(
    await db.query.manualProductGrants.findFirst({
      where: eq(manualProductGrants.userId, student.id),
    }),
  ).toMatchObject({ product: 'sll', expiresAt: new Date('2090-01-02T02:59:59.999Z') });
  expect(
    await db.query.productAccessEvents.findFirst({
      where: eq(productAccessEvents.targetUserId, student.id),
    }),
  ).toMatchObject({ actorUserId: actorId, action: 'granted' });
  expect((await auth.api.signInEmail({ body: { email, password } })).user.id).toBe(student.id);
});

test('concurrent account submissions create exactly one credential and grant for an email', async () => {
  const email = `${randomUUID()}@example.invalid`;
  emails.push(email);

  const form = new FormData();
  form.set('name', 'Concurrent Student');
  form.set('email', email);
  form.set('role', 'student');
  form.set('access', 'password');
  form.set('password', 'Isolated-test-password!');
  form.set('products', 'sll');
  form.set('termMode-sll', 'until');
  form.set('termDate-sll', '2090-01-01');

  const results = await Promise.allSettled([
    createAccount({ attempt: 0 }, form),
    createAccount({ attempt: 0 }, form),
  ]);
  const student = await db.query.user.findFirst({ where: eq(user.email, email) });
  if (!student) {
    throw new Error('The concurrent requests did not create the account.');
  }

  expect(results).toContainEqual({
    status: 'rejected',
    reason: new Error(`redirect:/admin/contas/${student.id}?criada=senha`),
  });
  expect(results).toContainEqual({
    status: 'fulfilled',
    value: expect.objectContaining({ errors: { email: 'Já existe uma conta com esse email.' } }),
  });
  expect(await db.query.account.findMany({ where: eq(account.userId, student.id) })).toHaveLength(
    1,
  );
  expect(
    await db.query.manualProductGrants.findMany({
      where: eq(manualProductGrants.userId, student.id),
    }),
  ).toHaveLength(1);
  expect(
    await db.query.productAccessEvents.findMany({
      where: eq(productAccessEvents.targetUserId, student.id),
    }),
  ).toHaveLength(1);
});

test('administrative invitations report delivery status and preserve the committed account on failure', async () => {
  for (const deliveryFails of [false, true]) {
    const email = `${randomUUID()}@example.invalid`;
    emails.push(email);
    deliverInvitation.mockClear();
    if (deliveryFails) {
      deliverInvitation.mockRejectedValueOnce(new Error('Test email delivery failure.'));
    }

    const form = new FormData();
    form.set('name', 'Invited Student');
    form.set('email', email);
    form.set('role', 'student');
    form.set('access', 'email');

    const result = await rejection(createAccount({ attempt: 0 }, form));
    const student = await db.query.user.findFirst({ where: eq(user.email, email) });
    if (!student) {
      throw new Error('The invited account was not created.');
    }

    const notice = deliveryFails ? 'sem-email' : 'email';
    expect(result).toMatchObject({
      message: `redirect:/admin/contas/${student.id}?criada=${notice}`,
    });
    expect(deliverInvitation).toHaveBeenCalledTimes(1);
    const [message] = deliverInvitation.mock.calls[0]!;
    expect(message.to).toBe(email);
    const url = new URL(message.url);
    expect(url.searchParams.get('callbackURL')).toBe('/redefinir-senha');
    expect(url.pathname).toMatch(/^\/api\/auth\/reset-password\//);
    const token = url.pathname.split('/').at(-1)!;
    try {
      if (!deliveryFails) {
        const password = 'Personal-invitation-password!';
        expect(await completePasswordRecovery(token, password)).toBe(true);
        expect((await auth.api.signInEmail({ body: { email, password } })).user.id).toBe(
          student.id,
        );
      }
    } finally {
      await db.delete(verification).where(eq(verification.value, student.id));
    }
  }
});

test('a revoked administrator cannot edit, disconnect, block or reset another account', async () => {
  const id = randomUUID();
  const email = `${id}@example.invalid`;
  emails.push(email);
  await db.insert(user).values({ id, email, name: 'Original Student', mustChangePassword: false });
  const sessionId = randomUUID();
  await db.insert(session).values({
    id: sessionId,
    token: randomUUID(),
    userId: id,
    expiresAt: new Date(Date.now() + 60_000),
  });
  const owner = await db.query.user.findFirst({ where: eq(user.id, id) });
  const form = new FormData();
  form.set('id', id);
  form.set('name', 'Edited Student');
  form.set('email', email);
  form.set('role', 'admin');
  form.set('mustChangePassword', 'no');
  form.set('credentialVersion', owner?.credentialVersion ?? '');
  form.set('blocked', 'yes');
  form.set('reason', 'Fixture block');

  await db.delete(session).where(eq(session.id, adminSessionId));
  const state = { message: '', saved: false };
  try {
    const results = await Promise.all([
      saveAccount(state, form),
      setAccountBlocked(state, form),
      endAccountSessions(state, form),
      resetStudentPassword(state, form),
      generateStudentTemporaryPassword(state, form),
    ]);
    for (const result of results) {
      expect(result).toEqual({
        message: 'Seu acesso mudou. Entre novamente para continuar.',
        saved: false,
      });
    }

    expect(await db.query.user.findFirst({ where: eq(user.id, id) })).toEqual(owner);
    expect(await db.query.session.findFirst({ where: eq(session.id, sessionId) })).toBeDefined();
    expect(await db.query.account.findFirst({ where: eq(account.userId, id) })).toBeUndefined();
  } finally {
    await db.insert(session).values({
      id: adminSessionId,
      token: randomUUID(),
      userId: actorId,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
  }
});

test.each([
  ['conta bloqueada', setAccountBlocked],
  ['sessões desconectadas', endAccountSessions],
] as const)(
  'account session actions close and audit visits with reason %s',
  async (reason, action) => {
    const target = randomUUID();
    const student = randomUUID();
    for (const id of [target, student]) {
      const email = `${id}@example.invalid`;
      emails.push(email);
      await db.insert(user).values({ id, email, name: 'Visit fixture', mustChangePassword: false });
    }

    const visitId = randomUUID();
    await db.insert(session).values({
      id: visitId,
      token: randomUUID(),
      userId: student,
      impersonatedBy: target,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await db.insert(supportImpersonationLog).values({
      kind: 'started',
      sessionId: visitId,
      staffId: target,
      studentId: student,
      action: 'entrar como aluna',
    });
    const data = new FormData();
    data.set('id', target);
    data.set('blocked', 'yes');
    data.set('reason', 'Fixture block');
    try {
      expect(await action({ message: '', saved: false }, data)).toMatchObject({ saved: true });
      expect(await db.query.session.findFirst({ where: eq(session.id, visitId) })).toBeUndefined();
      await action({ message: '', saved: false }, data);
      const history = await db.query.supportImpersonationLog.findMany({
        where: eq(supportImpersonationLog.sessionId, visitId),
      });
      expect(history.filter((event) => event.kind === 'ended')).toEqual([
        expect.objectContaining({ action: reason, staffId: target, studentId: student }),
      ]);
    } finally {
      await db
        .delete(supportImpersonationLog)
        .where(eq(supportImpersonationLog.sessionId, visitId));
    }
  },
);
