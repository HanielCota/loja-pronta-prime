import { afterAll, afterEach, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { auth } from '@/server/auth/auth';
import * as emailDelivery from '@/server/auth/emails';
import { completePasswordRecovery, hasPasswordRecoveryLink } from '@/server/auth/password-recovery';
import { passwordResetIdentifier } from '@/server/auth/password-reset-token';
import { db } from '@/server/db';
import { accountEmailJobs, user, verification } from '@/server/db/schema';

const send = mock(async (_email: { to: string; url: string }) => {});
mock.module('@/server/auth/emails', () => ({ ...emailDelivery, sendPasswordResetEmail: send }));
const { enqueuePasswordRecovery, processAccountEmail } =
  await import('@/server/auth/account-email-queue');

const ids: string[] = [];
const email = () => `${randomUUID()}@example.invalid`;
const password = 'Working-account-password!';

async function createAccount(address = email()) {
  const { user: owner } = await auth.api.createUser({
    body: { email: address, name: 'Queue test', password, data: { emailVerified: true } },
  });
  ids.push(owner.id);
  return owner;
}

afterEach(async () => {
  await db.delete(verification).where(inArray(verification.value, ids));
  await db.delete(user).where(inArray(user.id, ids));
  ids.length = 0;
  send.mockClear();
});

afterAll(() => db.$client.end());

test('accepted reset requests survive until a worker claims them without keeping unknown addresses', async () => {
  const owner = await createAccount();
  const unknown = email();
  await enqueuePasswordRecovery(unknown, '/sll');
  await enqueuePasswordRecovery(owner.email, '/sll');
  expect(send).not.toHaveBeenCalled();
  expect(await db.query.accountEmailJobs.findMany()).toContainEqual(
    expect.objectContaining({ userId: null, email: null, nextPath: null }),
  );
  expect(
    await db.query.verification.findFirst({ where: eq(verification.value, owner.id) }),
  ).toBeUndefined();
  await createAccount(unknown);

  await Promise.all([processAccountEmail(), processAccountEmail()]);
  expect(send).toHaveBeenCalledTimes(1);
  const [message] = send.mock.calls[0]!;
  expect(message.to).toBe(owner.email);
  const url = new URL(message.url);
  expect(url.searchParams.get('callbackURL')).toBe('/redefinir-senha?next=%2Fsll');
  const token = url.pathname.split('/').at(-1)!;
  expect(
    await db.query.verification.findFirst({ where: eq(verification.value, owner.id) }),
  ).toMatchObject({ identifier: passwordResetIdentifier(token) });
  expect(await completePasswordRecovery(token, 'New-account-password!')).toBe(true);
  expect(await db.query.accountEmailJobs.findMany()).toEqual([]);
});

test('a transient delivery failure retries the same link and keeps its original expiry', async () => {
  const owner = await createAccount();
  await enqueuePasswordRecovery(owner.email, undefined);
  send.mockRejectedValueOnce(new emailDelivery.EmailDeliveryError('network_error', true));
  await processAccountEmail();
  const job = await db.query.accountEmailJobs.findFirst({
    where: eq(accountEmailJobs.userId, owner.id),
  });
  expect(job?.attempts).toBe(1);
  const proof = await db.query.verification.findFirst({ where: eq(verification.value, owner.id) });
  expect(proof?.id).toBe(job?.id);

  await processAccountEmail();
  expect(send).toHaveBeenCalledTimes(1);
  await db
    .update(accountEmailJobs)
    .set({ nextAttemptAt: new Date(0) })
    .where(eq(accountEmailJobs.id, job!.id));
  await processAccountEmail();
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  expect(
    await db.query.verification.findFirst({ where: eq(verification.value, owner.id) }),
  ).toEqual(proof);
  expect(await db.query.accountEmailJobs.findMany()).toEqual([]);
});

test('credential changes prevent already accepted reset requests from issuing new proof', async () => {
  const owner = await createAccount();
  await enqueuePasswordRecovery(owner.email, undefined);
  await db.update(user).set({ credentialVersion: randomUUID() }).where(eq(user.id, owner.id));

  await processAccountEmail();
  expect(send).not.toHaveBeenCalled();
  expect(
    await db.query.verification.findFirst({ where: eq(verification.value, owner.id) }),
  ).toBeUndefined();
  expect(await db.query.accountEmailJobs.findMany()).toEqual([]);
});

test('a consumed link revokes queued password requests and their proof', async () => {
  const owner = await createAccount();
  await enqueuePasswordRecovery(owner.email, undefined);
  await processAccountEmail();
  const token = new URL(send.mock.calls[0]![0].url).pathname.split('/').at(-1)!;
  await enqueuePasswordRecovery(owner.email, undefined);

  expect(await completePasswordRecovery(token, 'New-account-password!')).toBe(true);
  await processAccountEmail();
  expect(send).toHaveBeenCalledTimes(1);
  expect(await hasPasswordRecoveryLink(token)).toBe(false);
  expect(await db.query.accountEmailJobs.findMany()).toEqual([]);
});

test('a late sender cannot clear an attempt claimed by another worker', async () => {
  const owner = await createAccount();
  await enqueuePasswordRecovery(owner.email, undefined);
  const firstStarted = Promise.withResolvers<void>();
  const secondStarted = Promise.withResolvers<void>();
  const firstMayFinish = Promise.withResolvers<void>();
  const secondMayFinish = Promise.withResolvers<void>();
  send.mockImplementationOnce(async () => {
    firstStarted.resolve();
    await firstMayFinish.promise;
  });
  send.mockImplementationOnce(async () => {
    secondStarted.resolve();
    await secondMayFinish.promise;
  });

  const first = processAccountEmail();
  let second: Promise<void> | undefined;
  try {
    await Promise.race([firstStarted.promise, first]);
    expect(send).toHaveBeenCalledTimes(1);
    await db
      .update(accountEmailJobs)
      .set({ nextAttemptAt: new Date(0) })
      .where(eq(accountEmailJobs.userId, owner.id));
    second = processAccountEmail();
    await Promise.race([secondStarted.promise, second]);
    expect(send).toHaveBeenCalledTimes(2);

    firstMayFinish.resolve();
    await first;
    expect(
      await db.query.accountEmailJobs.findFirst({ where: eq(accountEmailJobs.userId, owner.id) }),
    ).toMatchObject({ attempts: 2 });
    expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
  } finally {
    firstMayFinish.resolve();
    secondMayFinish.resolve();
    await Promise.all([first, second]);
  }

  expect(await db.query.accountEmailJobs.findMany()).toEqual([]);
});
