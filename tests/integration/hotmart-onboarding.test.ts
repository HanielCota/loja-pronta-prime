import { afterAll, afterEach, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { FIRST_PASSWORD_LINK_TTL_HOURS } from '@/config/auth';
import { auth } from '@/server/auth/auth';
import { DEFAULT_STUDENT_PASSWORD } from '@/server/auth/student-password';
import { completePasswordRecovery, hasPasswordRecoveryLink } from '@/server/auth/password-recovery';
import { passwordResetIdentifier } from '@/server/auth/password-reset-token';
import * as emailDelivery from '@/server/auth/emails';
import { db } from '@/server/db';
import {
  account,
  hotmartEvents,
  hotmartFirstAccessEmails,
  hotmartProductMappings,
  hotmartPurchases,
  studentProducts,
  user,
  verification,
} from '@/server/db/schema';
import type { HotmartPurchaseEvent } from '@/features/hotmart/event';
import { pendingRefundResult } from '@/features/hotmart/recovery';
import { getStudentExperience } from '@/features/sll/server/experience';
import { rejection } from '../support/rejection';

const send = mock(
  async (_message: Parameters<typeof emailDelivery.sendFirstPasswordEmail>[0]) => {},
);
mock.module('@/server/auth/emails', () => ({ ...emailDelivery, sendFirstPasswordEmail: send }));
mock.module('next/cache', () => ({ revalidateTag: () => {} }));
const { processHotmartEvent } = await import('@/features/hotmart/server/process-event');
const { processHotmartFirstAccessEmail } =
  await import('@/features/hotmart/server/first-access-email');

const code = randomUUID();
const emails: string[] = [];

function purchase(email = `${randomUUID()}@example.invalid`): HotmartPurchaseEvent {
  emails.push(email);
  return {
    id: randomUUID(),
    event: 'PURCHASE_APPROVED',
    creation_date: Date.now(),
    version: '2.0.0',
    data: {
      buyer: { email, name: 'New Student' },
      product: { ucode: code },
      purchase: { transaction: randomUUID(), order_date: Date.now() - 1000 },
    },
  };
}

function buyer(email: string) {
  return db.query.user.findFirst({ where: eq(user.email, email) });
}

afterEach(async () => {
  const buyers = await db.select({ id: user.id }).from(user).where(inArray(user.email, emails));
  await db.delete(verification).where(
    inArray(
      verification.value,
      buyers.map(({ id }) => id),
    ),
  );
  await db.delete(hotmartEvents).where(eq(hotmartEvents.productUcode, code));
  await db.delete(hotmartPurchases).where(eq(hotmartPurchases.productUcode, code));
  await db.delete(hotmartProductMappings).where(eq(hotmartProductMappings.productUcode, code));
  await db.delete(user).where(inArray(user.email, emails));
  emails.length = 0;
  send.mockClear();
});

afterAll(async () => {
  await db.$client.end();
});

async function mapCourse(expert: 'pri' | 'ze' = 'pri') {
  await db
    .insert(hotmartProductMappings)
    .values({ productUcode: code, access: 'sll', expert, primary: false });
}

test('parallel approvals create one temporary credential and one alternative first-password invitation', async () => {
  await mapCourse();
  const approved = purchase();
  const { email } = approved.data.buyer;
  await Promise.all([processHotmartEvent(approved), processHotmartEvent(purchase(email))]);
  await processHotmartEvent(approved);
  const student = (await buyer(email))!;
  expect(student).toMatchObject({
    email,
    role: 'user',
    mustChangePassword: true,
    usesDefaultStudentPassword: true,
    emailVerified: true,
  });
  const credentials = await db.query.account.findMany({
    where: eq(account.userId, student.id),
  });
  expect(credentials).toHaveLength(1);
  expect(credentials[0]!.password).not.toBe(DEFAULT_STUDENT_PASSWORD);
  expect(
    (await auth.api.signInEmail({ body: { email, password: DEFAULT_STUDENT_PASSWORD } })).user,
  ).toMatchObject({ id: student.id, mustChangePassword: true });
  expect(
    await db.query.studentProducts.findMany({ where: eq(studentProducts.userId, student.id) }),
  ).toMatchObject([{ product: 'sll' }]);

  await Promise.all([processHotmartFirstAccessEmail(), processHotmartFirstAccessEmail()]);
  expect(send).toHaveBeenCalledTimes(1);
  const [message] = send.mock.calls[0]!;
  expect(message.to).toBe(email);
  const url = new URL(message.url);
  expect(url.pathname).toMatch(/^\/api\/auth\/reset-password\/[A-Za-z0-9_-]{32}$/);
  expect(url.searchParams.get('callbackURL')).toBe('/redefinir-senha');
  const token = url.pathname.split('/').at(-1)!;
  expect(await hasPasswordRecoveryLink(token)).toBe(true);
  expect(
    await db.query.verification.findFirst({ where: eq(verification.value, student.id) }),
  ).toMatchObject({
    identifier: passwordResetIdentifier(token),
  });
  const password = 'My-new-personal-password!';
  expect(await completePasswordRecovery(token, password)).toBe(true);
  expect(await completePasswordRecovery(token, password)).toBe(false);
  expect((await auth.api.signInEmail({ body: { email, password } })).user.id).toBe(student.id);
  expect(await buyer(email)).toMatchObject({
    mustChangePassword: false,
    usesDefaultStudentPassword: false,
  });
  await rejection(auth.api.signInEmail({ body: { email, password: DEFAULT_STUDENT_PASSWORD } }));

  await processHotmartEvent(purchase(email));
  await processHotmartFirstAccessEmail();
  expect(send).toHaveBeenCalledTimes(1);
  expect((await auth.api.signInEmail({ body: { email, password } })).user.id).toBe(student.id);
});

test('an unsuccessful send leaves access active and retries with the exact same link', async () => {
  await mapCourse();
  const approved = purchase();
  await processHotmartEvent(approved);
  const student = (await buyer(approved.data.buyer.email))!;
  send.mockRejectedValueOnce(new Error('Provider unavailable'));
  await processHotmartFirstAccessEmail();
  await processHotmartFirstAccessEmail();
  expect(send).toHaveBeenCalledTimes(1);
  const pending = await db.query.hotmartFirstAccessEmails.findFirst({
    where: eq(hotmartFirstAccessEmails.userId, student.id),
  });
  expect(pending?.linkNonce).toMatch(/^[A-Za-z0-9_-]{32}$/);
  expect(await hasPasswordRecoveryLink(pending!.linkNonce!)).toBe(false);
  expect(
    await db.query.studentProducts.findMany({ where: eq(studentProducts.userId, student.id) }),
  ).toMatchObject([{ product: 'sll' }]);
  expect(
    (
      await auth.api.signInEmail({
        body: { email: student.email, password: DEFAULT_STUDENT_PASSWORD },
      })
    ).user.mustChangePassword,
  ).toBe(true);

  await db
    .update(hotmartFirstAccessEmails)
    .set({ nextAttemptAt: new Date(0) })
    .where(eq(hotmartFirstAccessEmails.userId, student.id));
  await processHotmartFirstAccessEmail();
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
  expect(
    await db.query.hotmartFirstAccessEmails.findFirst({
      where: eq(hotmartFirstAccessEmails.userId, student.id),
    }),
  ).toBeUndefined();
});

test('a Zé Mauro purchase invites an existing buyer whose password was retired', async () => {
  await mapCourse('ze');
  const approved = purchase();
  const { email } = approved.data.buyer;
  const id = randomUUID();
  await db.insert(user).values({ id, email, name: 'Existing Student', role: 'user' });
  await db.insert(account).values({ id, accountId: id, userId: id, providerId: 'credential' });

  expect(await processHotmartEvent(approved)).toBe('Compra aprovada; acesso liberado.');
  await processHotmartFirstAccessEmail();
  expect(send).toHaveBeenCalledTimes(1);
  const [invitation] = send.mock.calls[0]!;
  expect(invitation).toMatchObject({ to: email, legacyInvitation: false });
  const saved = (await db.query.verification.findFirst({ where: eq(verification.value, id) }))!;
  const hourMs = 60 * 60_000;
  expect(saved.expiresAt.getTime() - saved.createdAt.getTime()).toBe(
    FIRST_PASSWORD_LINK_TTL_HOURS * hourMs,
  );

  // Simulate the buyer opening the email two hours after issuance.
  await db
    .update(verification)
    .set({
      createdAt: new Date(saved.createdAt.getTime() - 2 * hourMs),
      expiresAt: new Date(saved.expiresAt.getTime() - 2 * hourMs),
    })
    .where(eq(verification.id, saved.id));

  await processHotmartEvent(purchase(email));
  await processHotmartFirstAccessEmail();
  expect(send).toHaveBeenCalledTimes(1);

  const token = new URL(invitation.url).pathname.split('/').at(-1)!;
  expect(await hasPasswordRecoveryLink(token)).toBe(true);
  const password = 'My-new-personal-password!';
  expect(await completePasswordRecovery(token, password)).toBe(true);
  expect((await auth.api.signInEmail({ body: { email, password } })).user.id).toBe(id);
  expect(await getStudentExperience(id)).toEqual({ expert: 'ze', allowed: ['ze'] });
});

test('a queued retry reuses the existing link issued by a previous release', async () => {
  await mapCourse();
  const approved = purchase();
  await processHotmartEvent(approved);
  const student = (await buyer(approved.data.buyer.email))!;
  const token = randomUUID();
  await db.insert(verification).values({
    id: `hotmart-first-access:${student.id}`,
    identifier: `reset-password:${token}`,
    value: student.id,
    expiresAt: new Date(Date.now() + 60_000),
  });
  await db
    .update(hotmartFirstAccessEmails)
    .set({ attempts: 1, nextAttemptAt: new Date(0) })
    .where(eq(hotmartFirstAccessEmails.userId, student.id));

  await processHotmartFirstAccessEmail();
  expect(send).toHaveBeenCalledTimes(1);
  const [message] = send.mock.calls[0]!;
  expect(new URL(message.url).pathname).toBe(`/api/auth/reset-password/${token}`);
  expect(await completePasswordRecovery(token, 'New-personal-password!')).toBe(true);
});

test('a refund before processing cancels the invitation when it removes all access', async () => {
  await mapCourse();
  const approved = purchase();
  await processHotmartEvent(approved);
  await processHotmartEvent({ ...approved, id: randomUUID(), event: 'PURCHASE_REFUNDED' });
  await processHotmartFirstAccessEmail();
  expect(send).not.toHaveBeenCalled();
  const student = (await buyer(approved.data.buyer.email))!;
  expect(
    await db.query.hotmartFirstAccessEmails.findFirst({
      where: eq(hotmartFirstAccessEmails.userId, student.id),
    }),
  ).toBeUndefined();
});

test('a refund deactivates a recorded purchase while its product is unconfigured', async () => {
  const approved = purchase();
  const transaction = approved.data.purchase.transaction;
  const purchasedAt = new Date(approved.creation_date - 1000);
  await db.insert(hotmartPurchases).values({
    transaction,
    buyerEmail: approved.data.buyer.email,
    productUcode: code,
    active: true,
    purchasedAt,
    expiresAt: new Date(approved.creation_date + 86_400_000),
    lastEventAt: new Date(approved.creation_date),
  });

  expect(
    await processHotmartEvent({
      ...approved,
      id: randomUUID(),
      event: 'PURCHASE_REFUNDED',
      creation_date: approved.creation_date + 1000,
    }),
  ).toBe('Reembolso recebido; acesso recalculado.');
  expect(
    await db.query.hotmartPurchases.findFirst({
      where: eq(hotmartPurchases.transaction, transaction),
    }),
  ).toMatchObject({ active: false, purchasedAt });
});

test('purchase replay ignores a pending refund that identifies a different product', async () => {
  await mapCourse();
  const approved = purchase();
  approved.data.product.id = 101;
  await db.insert(hotmartEvents).values({
    id: randomUUID(),
    event: 'PURCHASE_REFUNDED',
    transaction: approved.data.purchase.transaction,
    buyerEmail: approved.data.buyer.email,
    productUcode: code,
    productId: 102,
    result: 'Produto sem acesso configurado.',
  });
  expect(await processHotmartEvent(approved)).toBe('Compra aprovada; acesso liberado.');
  await db
    .update(hotmartEvents)
    .set({ productId: 101 })
    .where(eq(hotmartEvents.transaction, approved.data.purchase.transaction));
  expect(await processHotmartEvent({ ...approved, id: randomUUID() })).toBe(pendingRefundResult);
});

test('a purchase event without a product ID preserves the known product identity', async () => {
  await mapCourse();
  const approved = purchase();
  approved.data.product.id = 101;
  await processHotmartEvent(approved);
  await processHotmartEvent({
    ...approved,
    id: randomUUID(),
    creation_date: approved.creation_date + 1000,
    data: { ...approved.data, product: { ucode: code } },
  });
  expect(
    await db.query.hotmartPurchases.findFirst({
      where: eq(hotmartPurchases.transaction, approved.data.purchase.transaction),
    }),
  ).toMatchObject({ productId: 101, active: true });
});

test('a stale membership row cannot trigger a first-access invitation after the purchase expires', async () => {
  await mapCourse();
  const approved = purchase();
  await processHotmartEvent(approved);
  const student = (await buyer(approved.data.buyer.email))!;
  await db
    .update(hotmartPurchases)
    .set({ expiresAt: new Date(Date.now() - 100) })
    .where(eq(hotmartPurchases.transaction, approved.data.purchase.transaction));

  expect(
    await db.query.studentProducts.findMany({ where: eq(studentProducts.userId, student.id) }),
  ).toHaveLength(1);
  await processHotmartFirstAccessEmail();
  expect(send).not.toHaveBeenCalled();
  expect(
    await db.query.hotmartFirstAccessEmails.findFirst({
      where: eq(hotmartFirstAccessEmails.userId, student.id),
    }),
  ).toBeUndefined();
});

test('an earlier sender cannot delete a later attempt while that attempt is in flight', async () => {
  await mapCourse();
  const approved = purchase();
  await processHotmartEvent(approved);
  const student = (await buyer(approved.data.buyer.email))!;
  const firstStarted = Promise.withResolvers<void>();
  const secondStarted = Promise.withResolvers<void>();
  const firstFinished = Promise.withResolvers<void>();
  const secondFinished = Promise.withResolvers<void>();
  send.mockImplementationOnce(() => {
    firstStarted.resolve();
    return firstFinished.promise;
  });
  send.mockImplementationOnce(() => {
    secondStarted.resolve();
    return secondFinished.promise;
  });

  const first = processHotmartFirstAccessEmail();
  let second: Promise<void> | undefined;
  try {
    await Promise.race([firstStarted.promise, first]);
    await db
      .update(hotmartFirstAccessEmails)
      .set({ nextAttemptAt: new Date(0) })
      .where(eq(hotmartFirstAccessEmails.userId, student.id));

    second = processHotmartFirstAccessEmail();
    await Promise.race([secondStarted.promise, second]);
    expect(send).toHaveBeenCalledTimes(2);
    firstFinished.resolve();
    await first;
    expect(
      await db.query.hotmartFirstAccessEmails.findFirst({
        where: eq(hotmartFirstAccessEmails.userId, student.id),
      }),
    ).toMatchObject({ attempts: 2 });
  } finally {
    firstFinished.resolve();
    secondFinished.resolve();
    await Promise.all([first, second]);
  }

  expect(
    await db.query.hotmartFirstAccessEmails.findFirst({
      where: eq(hotmartFirstAccessEmails.userId, student.id),
    }),
  ).toBeUndefined();
});
