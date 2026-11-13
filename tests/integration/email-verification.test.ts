import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import * as emailDelivery from '@/server/auth/emails';
import { auth } from '@/server/auth/auth';
import { db } from '@/server/db';
import { accountEmailJobs, session, user, verification } from '@/server/db/schema';
import { rejection } from '../support/rejection';

const deliver = mock(async (_message: { to: string; url: string }) => {});
const adminId = randomUUID();
const adminSessionId = randomUUID();
mock.module('@/server/auth/emails', () => ({ ...emailDelivery, sendVerificationEmail: deliver }));
mock.module('@/features/admin/server/access', () => ({
  requireAdmin: async () => ({ user: { id: adminId }, session: { id: adminSessionId } }),
}));
mock.module('next/cache', () => ({ revalidateTag: () => {}, revalidatePath: () => {} }));

const { saveAccount } = await import('@/features/admin/server/account-actions');
const { confirmAccountEmail } = await import('@/server/auth/email-verification');
const { enqueueEmailVerification, processAccountEmail } =
  await import('@/server/auth/account-email-queue');

const users: string[] = [];
const password = 'Verification-test-password!';

beforeAll(async () => {
  users.push(adminId);
  await db.insert(user).values({
    id: adminId,
    name: 'Verification administrator',
    email: `${adminId}@example.invalid`,
    role: 'admin',
    mustChangePassword: false,
  });
  await db.insert(session).values({
    id: adminSessionId,
    token: randomUUID(),
    userId: adminId,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
});

afterAll(async () => {
  await db.delete(verification).where(inArray(verification.value, users));
  await db.delete(user).where(inArray(user.id, users));
  await db.$client.end();
});

async function createUnverifiedAccount(email = `${randomUUID()}@example.invalid`) {
  const created = await auth.api.createUser({
    body: { email, password, name: 'Verification test', data: { emailVerified: false } },
  });
  users.push(created.user.id);
  const [owner] = await db
    .select({
      id: user.id,
      email: user.email,
      credentialVersion: user.credentialVersion,
    })
    .from(user)
    .where(eq(user.id, created.user.id));
  return owner!;
}

async function sendLink(owner: { id: string; email: string; credentialVersion: string | null }) {
  const before = deliver.mock.calls.length;
  await enqueueEmailVerification(owner.id, owner.email, owner.credentialVersion, '/sll');
  await processAccountEmail();
  expect(deliver.mock.calls).toHaveLength(before + 1);
  return new URL(deliver.mock.calls[before]![0].url).searchParams.get('token')!;
}

async function changeEmail(id: string, email: string) {
  const form = new FormData();
  form.set('id', id);
  form.set('name', 'Verification test');
  form.set('email', email);
  form.set('role', 'student');
  form.set('mustChangePassword', 'no');
  expect(await saveAccount({ message: '', saved: false }, form)).toMatchObject({ saved: true });
}

test('sign-in sends a link whose stored proof is single-use and whose destination is preserved', async () => {
  const owner = await createUnverifiedAccount();
  const before = deliver.mock.calls.length;
  const failure = await rejection(
    auth.api.signInEmail({
      body: { email: owner.email, password, callbackURL: '/entrar?next=%2Fsll' },
    }),
  );
  expect(failure).toMatchObject({ body: { code: 'EMAIL_NOT_VERIFIED' } });
  expect(deliver.mock.calls).toHaveLength(before);
  expect(
    await db.query.accountEmailJobs.findFirst({ where: eq(accountEmailJobs.userId, owner.id) }),
  ).toMatchObject({ kind: 'verification', attempts: 0 });
  await processAccountEmail();

  expect(deliver.mock.calls).toHaveLength(before + 1);
  const [message] = deliver.mock.calls[before]!;
  expect(message.to).toBe(owner.email);
  const url = new URL(message.url);
  expect(url.pathname).toBe('/api/auth/verify-email');
  expect(url.searchParams.get('next')).toBe('/sll');
  const token = url.searchParams.get('token')!;
  const stored = await db.query.verification.findFirst({
    where: eq(verification.value, owner.id),
  });
  expect(stored?.identifier).toStartWith('verify-email:');
  expect(stored?.identifier).not.toContain(token);
  const otherToken = await sendLink(owner);

  const results = await Promise.all([
    confirmAccountEmail(token),
    confirmAccountEmail(token),
    confirmAccountEmail(otherToken),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await db.query.verification.findMany({ where: eq(verification.value, owner.id) })).toEqual(
    [],
  );
  const signedIn = await auth.api.signInEmail({ body: { email: owner.email, password } });
  expect(signedIn.user).toMatchObject({ id: owner.id, emailVerified: true });
});

test('changing the email invalidates earlier links even if the address is reused or restored', async () => {
  const owner = await createUnverifiedAccount();
  const staleToken = await sendLink(owner);
  const newEmail = `${randomUUID()}@example.invalid`;
  await changeEmail(owner.id, newEmail);

  const recipient = await createUnverifiedAccount(owner.email);
  expect(await confirmAccountEmail(staleToken)).toBe(false);
  expect(await db.query.user.findFirst({ where: eq(user.id, recipient.id) })).toMatchObject({
    emailVerified: false,
  });
  const count = deliver.mock.calls.length;
  await enqueueEmailVerification(owner.id, owner.email, owner.credentialVersion, '/sll');
  await processAccountEmail();
  expect(deliver.mock.calls).toHaveLength(count);

  await changeEmail(recipient.id, `${randomUUID()}@example.invalid`);
  await changeEmail(owner.id, owner.email);
  expect(await confirmAccountEmail(staleToken)).toBe(false);
  expect(await db.query.user.findFirst({ where: eq(user.id, owner.id) })).toMatchObject({
    emailVerified: false,
  });
  await enqueueEmailVerification(owner.id, owner.email, owner.credentialVersion, '/sll');
  await processAccountEmail();
  expect(deliver.mock.calls).toHaveLength(count);
  const current = await db.query.user.findFirst({ where: eq(user.id, owner.id) });
  expect(await confirmAccountEmail(await sendLink(current!))).toBe(true);
});

test('an expired confirmation leaves the account unverified', async () => {
  const owner = await createUnverifiedAccount();
  const token = await sendLink(owner);
  await db
    .update(verification)
    .set({ expiresAt: new Date(0) })
    .where(eq(verification.value, owner.id));

  expect(await confirmAccountEmail(token)).toBe(false);
  expect(await db.query.user.findFirst({ where: eq(user.id, owner.id) })).toMatchObject({
    emailVerified: false,
  });
});
