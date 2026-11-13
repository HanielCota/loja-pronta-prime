import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@/server/db';
import * as s from '@/server/db/schema';
import { auth } from '@/server/auth/auth';
import { DEFAULT_STUDENT_PASSWORD } from '@/server/auth/student-password';
import { completePasswordRecovery, sendRecoveryLink } from '@/server/auth/password-recovery';
import { parseHotmartEvent } from '@/features/hotmart/event';
import { pendingRefundResult, staleHotmartEventResult } from '@/features/hotmart/recovery';
import { hasMentorshipPurchase } from '@/features/hotmart/server/mentorship-purchase';
import { productIdentityConflict } from '@/features/hotmart/server/product-identity';
import { rejectionMessage } from '../support/rejection';
import * as emailDelivery from '@/server/auth/emails';

const deliverReset = mock(async (_message: { to: string; url: string }) => {});
mock.module('@/server/auth/emails', () => ({
  ...emailDelivery,
  sendPasswordResetEmail: deliverReset,
}));

let authorized = true;
const adminId = randomUUID();
const adminSessionId = randomUUID();
mock.module('@/features/admin/server/access', () => ({
  requireAdmin: async () => {
    if (!authorized) throw new Error('unauthorized');
    return { user: { id: adminId }, session: { id: adminSessionId } };
  },
}));
mock.module('next/cache', () => ({
  revalidateTag: () => {},
  revalidatePath: () => {},
  refresh: () => {},
}));
mock.module('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
const { processHotmartEvent } = await import('@/features/hotmart/server/process-event');
const { getHotmartPendingState } = await import('@/features/hotmart/server/pending-events');
const { replayPendingHotmartEvents } = await import('@/features/hotmart/server/replay-events');
const { saveExpertOffer } = await import('@/features/sll/server/experience-actions');
const { retryHotmartPendingEvents, saveHotmartSettings } =
  await import('@/features/hotmart/server/actions');
const codes: string[] = [];
const emails: string[] = [];

function purchase(productId = 6102550, code: string = randomUUID()) {
  const email = `${randomUUID()}@example.invalid`;
  codes.push(code);
  emails.push(email);
  return parseHotmartEvent({
    id: randomUUID(),
    event: 'PURCHASE_APPROVED',
    version: '2.0.0',
    creation_date: Date.now() - 1000,
    data: {
      product: { id: productId, ucode: code, name: 'Recovery course' },
      buyer: { email, name: 'Recovered student' },
      purchase: { transaction: randomUUID(), order_date: Date.now() - 86400000 },
    },
  }).data!;
}
async function map(code: string) {
  await db
    .insert(s.hotmartProductMappings)
    .values({ productUcode: code, access: 'sll', expert: 'pri', primary: false });
}
beforeAll(async () => {
  await db.insert(s.user).values({
    id: adminId,
    email: `${adminId}@example.invalid`,
    name: 'Recovery Admin',
    role: 'admin',
    mustChangePassword: false,
  });
  await db.insert(s.session).values({
    id: adminSessionId,
    userId: adminId,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
});
afterAll(async () => {
  await db.delete(s.hotmartEvents).where(inArray(s.hotmartEvents.productUcode, codes));
  await db.delete(s.hotmartPurchases).where(inArray(s.hotmartPurchases.productUcode, codes));
  await db
    .delete(s.hotmartProductMappings)
    .where(inArray(s.hotmartProductMappings.productUcode, codes));
  await db.delete(s.hotmartProductIds).where(inArray(s.hotmartProductIds.productUcode, codes));
  await db.delete(s.user).where(inArray(s.user.email, emails));
  await db.delete(s.user).where(eq(s.user.id, adminId));
  await db.$client.end();
});

test('all three mentorship offers bind their codes and grant only the mentorship', async () => {
  for (const id of [8885750, 8895636, 9082512]) {
    await db
      .insert(s.hotmartProductIds)
      .values({ productId: id, access: 'mentorship', expert: 'ze' });
    const approval = purchase(id);
    expect(await processHotmartEvent(approval)).toBe(
      'Compra aprovada; acesso à mentoria liberado.',
    );
    const buyer = await db.query.user.findFirst({
      where: eq(s.user.email, approval.data.buyer.email),
    });
    expect(await hasMentorshipPurchase(buyer!.id)).toBe(true);
    expect(
      await db.query.studentProducts.findMany({ where: eq(s.studentProducts.userId, buyer!.id) }),
    ).toEqual([]);
    expect(await processHotmartEvent(purchase(6102550, approval.data.product.ucode))).toBe(
      productIdentityConflict,
    );
    const otherDelivery = purchase(id, approval.data.product.ucode);
    otherDelivery.data.product.id = undefined;
    expect(await processHotmartEvent(otherDelivery)).toBe(
      'Compra aprovada; acesso à mentoria liberado.',
    );
    const refunded = {
      ...approval,
      id: randomUUID(),
      event: 'PURCHASE_REFUNDED',
      creation_date: approval.creation_date + 1,
      data: { ...approval.data, product: { ...approval.data.product, id: undefined } },
    };
    expect(await processHotmartEvent(refunded)).toBe('Reembolso recebido; acesso recalculado.');
    expect(await hasMentorshipPurchase(buyer!.id)).toBe(false);
    const unrelated = new FormData();
    unrelated.set('code', approval.data.product.ucode);
    unrelated.set('access', 'sll');
    unrelated.set('expert', 'ze');
    expect(await rejectionMessage(saveExpertOffer(unrelated))).toContain('resultado=offer-used');
  }
});

test('a scoped mentorship replay preserves refunds and skips other products', async () => {
  const id = 6_129_712;
  const paid = purchase(id);
  const refunded = purchase(id, paid.data.product.ucode);
  const unrelated = purchase();
  for (const event of [
    paid,
    refunded,
    unrelated,
    {
      ...refunded,
      id: randomUUID(),
      event: 'PURCHASE_REFUNDED',
      creation_date: refunded.creation_date + 1,
    },
  ]) {
    expect(await processHotmartEvent(event)).toBe('Produto sem acesso configurado.');
  }

  await db
    .insert(s.hotmartProductIds)
    .values({ productId: id, access: 'mentorship', expert: 'ze' });
  await map(unrelated.data.product.ucode);
  expect(await replayPendingHotmartEvents({ productIds: [id] })).toEqual({
    recovered: 3,
    failed: 0,
  });
  const buyer = await db.query.user.findFirst({ where: eq(s.user.email, paid.data.buyer.email) });
  expect(await hasMentorshipPurchase(buyer!.id)).toBe(true);
  expect(
    await db.query.hotmartPurchases.findFirst({
      where: eq(s.hotmartPurchases.transaction, refunded.data.purchase.transaction),
    }),
  ).toMatchObject({ active: false, userId: null });
  expect(
    await db.query.hotmartPurchases.findFirst({
      where: eq(s.hotmartPurchases.transaction, unrelated.data.purchase.transaction),
    }),
  ).toBeUndefined();
});

test('Hotmart pending pagination stays on the last populated page and returns stable ties', async () => {
  const code = randomUUID();
  codes.push(code);
  const receivedAt = new Date('2026-01-01T00:00:00Z');
  await db.insert(s.hotmartEvents).values(
    Array.from({ length: 26 }, (_, index) => ({
      id: `${code}-${String(index).padStart(2, '0')}`,
      event: 'PURCHASE_APPROVED',
      transaction: `fixture-${index}`,
      buyerEmail: 'pending@example.invalid',
      productUcode: code,
      receivedAt,
      result: 'Produto sem acesso configurado.',
    })),
  );
  const last = await getHotmartPendingState([` ${code}\0 `, 'ignored'], ['999999', '1']);
  expect(last).toMatchObject({
    query: code,
    total: 26,
    page: 2,
    events: [{ event: { id: `${code}-00` } }],
  });
  expect(last.all).toBeGreaterThanOrEqual(last.total);

  await db
    .update(s.hotmartEvents)
    .set({ result: 'Aviso processado.' })
    .where(eq(s.hotmartEvents.id, `${code}-25`));
  const updated = await getHotmartPendingState(code, '2');
  expect(updated).toMatchObject({ total: 25, page: 1 });
  expect(updated.events).toHaveLength(25);
  expect(updated.events[0]?.event.id).toBe(`${code}-24`);
  expect(await getHotmartPendingState(`${code}%`, '2')).toMatchObject({
    total: 0,
    page: 1,
    events: [],
  });
});

test('revoking the initiating admin prevents settings changes and rolls back replay effects', async () => {
  const event = purchase();
  await processHotmartEvent(event);
  await map(event.data.product.ucode);
  const form = new FormData();
  form.set('token', 'integration-only');
  form.set('sllCode', randomUUID());
  form.set('storeCode', randomUUID());
  const [before] = await db.select().from(s.hotmartSettings);
  await db.update(s.user).set({ role: 'user' }).where(eq(s.user.id, adminId));
  try {
    expect(await saveHotmartSettings({ message: '', saved: false }, form)).toMatchObject({
      saved: false,
    });
    const actor = { userId: adminId, sessionId: adminSessionId };
    expect(await replayPendingHotmartEvents(event.data.product.ucode, actor)).toEqual({
      recovered: 0,
      failed: 1,
    });
    expect(
      await db.query.user.findFirst({ where: eq(s.user.email, event.data.buyer.email) }),
    ).toBeUndefined();
    expect(
      await db.query.hotmartPurchases.findFirst({
        where: eq(s.hotmartPurchases.transaction, event.data.purchase.transaction),
      }),
    ).toBeUndefined();
    expect(
      await db.query.hotmartEvents.findFirst({ where: eq(s.hotmartEvents.id, event.id) }),
    ).toMatchObject({
      result: 'Produto sem acesso configurado.',
    });
    const [after] = await db.select().from(s.hotmartSettings);
    expect(after).toEqual(before);
  } finally {
    await db.update(s.user).set({ role: 'admin' }).where(eq(s.user.id, adminId));
  }
});

test('a stored refund can be recovered after the purchase product loses its mapping', async () => {
  const event = purchase();
  const { transaction } = event.data.purchase;
  await map(event.data.product.ucode);
  await processHotmartEvent(event);
  await db
    .delete(s.hotmartProductMappings)
    .where(eq(s.hotmartProductMappings.productUcode, event.data.product.ucode));
  await db.insert(s.hotmartEvents).values({
    id: randomUUID(),
    event: 'PURCHASE_REFUNDED',
    transaction,
    buyerEmail: event.data.buyer.email,
    productUcode: event.data.product.ucode,
    productId: event.data.product.id,
    eventVersion: event.version,
    eventCreatedAt: new Date(event.creation_date + 1000),
    result: 'Produto sem acesso configurado.',
  });
  expect(await replayPendingHotmartEvents(event.data.product.ucode)).toEqual({
    recovered: 1,
    failed: 0,
  });
  expect(
    await db.query.hotmartPurchases.findFirst({
      where: eq(s.hotmartPurchases.transaction, transaction),
    }),
  ).toMatchObject({ active: false });
});

test('configuring a product recovers its retained approval and creates a working account', async () => {
  const event = purchase();
  expect(await processHotmartEvent(event)).toBe('Produto sem acesso configurado.');
  expect(
    await db.query.user.findFirst({ where: eq(s.user.email, event.data.buyer.email) }),
  ).toBeUndefined();
  const pending = await getHotmartPendingState(event.data.buyer.email, '1');
  expect(pending.total).toBe(1);
  expect(pending.events[0]?.configured).toBe(false);
  expect(pending.events[0]?.event).toMatchObject({
    productName: 'Recovery course',
    orderedAt: new Date(event.data.purchase.order_date!),
  });
  const form = new FormData();
  form.set('code', event.data.product.ucode);
  form.set('access', 'sll');
  form.set('expert', 'pri');
  form.set('returnToHotmart', '1');
  expect(await rejectionMessage(saveExpertOffer(form))).toContain(
    'redirect:/admin/hotmart?resultado=configured',
  );
  expect((await getHotmartPendingState(event.data.buyer.email, '1')).total).toBe(0);
  const account = await db.query.user.findFirst({
    where: eq(s.user.email, event.data.buyer.email),
  });
  expect(account).toBeDefined();
  expect(
    await db.query.studentProducts.findMany({ where: eq(s.studentProducts.userId, account!.id) }),
  ).toMatchObject([{ product: 'sll' }]);
  expect(
    await db.query.hotmartPurchases.findFirst({
      where: eq(s.hotmartPurchases.transaction, event.data.purchase.transaction),
    }),
  ).toMatchObject({ purchasedAt: new Date(event.data.purchase.order_date!), active: true });
  expect(
    (
      await auth.api.signInEmail({
        body: { email: event.data.buyer.email, password: DEFAULT_STUDENT_PASSWORD },
      })
    ).user,
  ).toMatchObject({ id: account!.id, mustChangePassword: true });
  expect(
    await db.query.account.findFirst({ where: eq(s.account.userId, account!.id) }),
  ).toBeDefined();
  expect(await sendRecoveryLink(event.data.buyer.email, '/redefinir-senha')).toBe(true);
  expect(deliverReset).toHaveBeenCalledTimes(1);
  const [message] = deliverReset.mock.calls[0]!;
  expect(message.to).toBe(event.data.buyer.email);
  const token = new URL(message.url).pathname.split('/').at(-1)!;
  const personal = 'Recovered-personal-password!';
  expect(await completePasswordRecovery(token, personal)).toBe(true);
  const login = await auth.api.signInEmail({
    body: { email: event.data.buyer.email, password: personal },
  });
  expect(login.user.id).toBe(account!.id);
});

test('repeated and concurrent recovery preserve existing personal passwords and create one purchase', async () => {
  const event = purchase();
  await auth.api.createUser({
    body: {
      email: event.data.buyer.email,
      password: 'PersonalPassword123!',
      name: 'Existing student',
      role: 'user',
      data: { emailVerified: true, mustChangePassword: false },
    },
  });
  const existing = await db.query.user.findFirst({
    where: eq(s.user.email, event.data.buyer.email),
    with: { accounts: true },
  });
  await processHotmartEvent(event);
  await map(event.data.product.ucode);
  await Promise.all([
    replayPendingHotmartEvents(event.data.product.ucode),
    replayPendingHotmartEvents(event.data.product.ucode),
  ]);
  expect(await replayPendingHotmartEvents(event.data.product.ucode)).toEqual({
    recovered: 0,
    failed: 0,
  });
  expect(
    await db.query.hotmartPurchases.findMany({
      where: eq(s.hotmartPurchases.transaction, event.data.purchase.transaction),
    }),
  ).toHaveLength(1);
  expect(
    (
      await auth.api.signInEmail({
        body: { email: event.data.buyer.email, password: 'PersonalPassword123!' },
      })
    ).user.email,
  ).toBe(event.data.buyer.email);
  expect(
    await db.query.user.findFirst({
      where: eq(s.user.email, event.data.buyer.email),
      with: { accounts: true },
    }),
  ).toEqual(existing);
});

test('an unmapped refund blocks a live approval and recovery never restores the refunded purchase', async () => {
  const event = purchase();
  await processHotmartEvent({
    ...event,
    id: randomUUID(),
    event: 'PURCHASE_REFUNDED',
    creation_date: event.creation_date + 1,
  });
  await map(event.data.product.ucode);
  expect(await processHotmartEvent(event)).toBe(pendingRefundResult);
  await replayPendingHotmartEvents(event.data.product.ucode);
  const recorded = await db.query.hotmartPurchases.findFirst({
    where: eq(s.hotmartPurchases.transaction, event.data.purchase.transaction),
  });
  expect(recorded?.active).toBe(false);
  if (recorded?.userId)
    expect(
      await db.query.studentProducts.findMany({
        where: eq(s.studentProducts.userId, recorded.userId),
      }),
    ).toHaveLength(0);
});

test('pending refunds apply only to compatible product identities', async () => {
  const event = purchase();
  const productId = event.data.product.id!;
  const { transaction } = event.data.purchase;
  const refundId = randomUUID();
  await map(event.data.product.ucode);
  await db.insert(s.hotmartEvents).values({
    id: refundId,
    event: 'PURCHASE_REFUNDED',
    transaction,
    buyerEmail: event.data.buyer.email,
    productUcode: event.data.product.ucode,
    productId: productId + 1,
    result: 'Produto sem acesso configurado.',
  });
  expect(await processHotmartEvent(event)).toBe('Compra aprovada; acesso liberado.');

  const next = {
    ...event,
    id: randomUUID(),
    creation_date: event.creation_date + 1000,
    data: { ...event.data, product: { ucode: event.data.product.ucode } },
  };
  expect(await processHotmartEvent(next)).toBe('Compra aprovada; acesso liberado.');
  const stored = await db.query.hotmartPurchases.findFirst({
    where: eq(s.hotmartPurchases.transaction, transaction),
  });
  expect(stored).toMatchObject({ productId, active: true });

  await db.update(s.hotmartEvents).set({ productId }).where(eq(s.hotmartEvents.id, refundId));
  expect(await processHotmartEvent({ ...next, id: randomUUID() })).toBe(pendingRefundResult);
});

test('unknown products, undated approvals and legacy events stay pending without synthetic dates', async () => {
  const unknown = purchase();
  await processHotmartEvent(unknown);
  expect(await replayPendingHotmartEvents(unknown.data.product.ucode)).toEqual({
    recovered: 0,
    failed: 0,
  });
  const undated = purchase();
  await processHotmartEvent({
    ...undated,
    data: { ...undated.data, purchase: { transaction: undated.data.purchase.transaction } },
  });
  await map(undated.data.product.ucode);
  expect(await replayPendingHotmartEvents(undated.data.product.ucode)).toEqual({
    recovered: 0,
    failed: 0,
  });
  const legacy = purchase();
  await map(legacy.data.product.ucode);
  await db.insert(s.hotmartEvents).values({
    id: legacy.id,
    event: legacy.event,
    transaction: legacy.data.purchase.transaction,
    buyerEmail: legacy.data.buyer.email,
    productUcode: legacy.data.product.ucode,
    productId: 6102550,
    result: 'Produto sem acesso configurado.',
  });
  expect(await replayPendingHotmartEvents(legacy.data.product.ucode)).toEqual({
    recovered: 0,
    failed: 0,
  });
  expect(
    await db.query.user.findFirst({ where: eq(s.user.email, legacy.data.buyer.email) }),
  ).toBeUndefined();
});

test('recovery applies matching historical refunds without requiring a current product mapping', async () => {
  const event = purchase();
  const { transaction } = event.data.purchase;
  const code = event.data.product.ucode;
  const sourceSha256 = randomUUID();
  const buyerId = randomUUID();
  const createdAt = new Date(event.creation_date);
  await db
    .insert(s.user)
    .values({ id: buyerId, name: 'Historical buyer', email: event.data.buyer.email });
  try {
    await db.insert(s.salesHistoryImports).values({ sourceSha256, preparedSha256: sourceSha256 });
    await db.insert(s.historicalSllPurchases).values({
      transaction,
      sourceSha256,
      sourceProductId: '6102550',
      buyerEmail: event.data.buyer.email,
      userId: buyerId,
      purchasedAt: new Date(Date.now() - 60_000),
      expiresAt: new Date(Date.now() + 60_000),
    });
    await db.insert(s.studentProducts).values({ userId: buyerId, product: 'sll' });
    await db.insert(s.hotmartEvents).values({
      id: event.id,
      event: 'PURCHASE_CHARGEBACK',
      transaction,
      buyerEmail: event.data.buyer.email,
      productUcode: code,
      productId: 6102551,
      eventVersion: event.version,
      eventCreatedAt: createdAt,
      result: staleHotmartEventResult,
    });

    const pending = () => getHotmartPendingState(event.data.buyer.email);
    expect((await pending()).events[0]).toMatchObject({
      configured: false,
      recordedRevocation: false,
    });
    expect(await replayPendingHotmartEvents(code)).toEqual({ recovered: 0, failed: 0 });
    await db
      .update(s.hotmartEvents)
      .set({ productId: 6102550 })
      .where(eq(s.hotmartEvents.id, event.id));
    expect((await pending()).events[0]).toMatchObject({
      configured: false,
      recordedRevocation: true,
    });
    expect(await replayPendingHotmartEvents(code)).toEqual({ recovered: 1, failed: 0 });
    expect((await pending()).total).toBe(0);
    expect(
      await db.query.historicalSllPurchases.findFirst({
        where: eq(s.historicalSllPurchases.transaction, transaction),
      }),
    ).toMatchObject({ active: false });
    expect(
      await db.query.studentProducts.findFirst({
        where: eq(s.studentProducts.userId, buyerId),
      }),
    ).toBeUndefined();
  } finally {
    await db
      .delete(s.historicalSllPurchases)
      .where(eq(s.historicalSllPurchases.transaction, transaction));
    await db
      .delete(s.salesHistoryImports)
      .where(eq(s.salesHistoryImports.sourceSha256, sourceSha256));
    await db.delete(s.user).where(eq(s.user.id, buyerId));
  }
});

test('pending search includes older records, numeric IDs and literal wildcard characters', async () => {
  const event = purchase();
  await processHotmartEvent(event);
  expect((await getHotmartPendingState('6102550', '1')).total).toBeGreaterThan(0);
  expect((await getHotmartPendingState('%', '1')).total).toBe(0);
  expect((await getHotmartPendingState(event.data.buyer.email, '1')).events[0]?.event.id).toBe(
    event.id,
  );
});

test('recovery and pending buyer data require administrative access', async () => {
  authorized = false;
  try {
    expect(await rejectionMessage(retryHotmartPendingEvents())).toContain('unauthorized');
    expect(await rejectionMessage(getHotmartPendingState('', '1'))).toContain('unauthorized');
  } finally {
    authorized = true;
  }
});

test('a delayed refund revokes an active purchase and cannot be reversed by later approval', async () => {
  const approved = purchase();
  await map(approved.data.product.ucode);
  expect(await processHotmartEvent(approved)).toBe('Compra aprovada; acesso liberado.');
  const refund = {
    ...approved,
    id: randomUUID(),
    event: 'PURCHASE_REFUNDED',
    creation_date: approved.creation_date - 1000,
    data: {
      ...approved.data,
      purchase: { transaction: approved.data.purchase.transaction },
    },
  };
  expect(await processHotmartEvent(refund)).toBe('Reembolso recebido; acesso recalculado.');
  const stored = await db.query.hotmartPurchases.findFirst({
    where: eq(s.hotmartPurchases.transaction, approved.data.purchase.transaction),
  });
  expect(stored).toMatchObject({ active: false, lastEventAt: new Date(approved.creation_date) });
  expect(
    await db.query.studentProducts.findFirst({
      where: eq(s.studentProducts.userId, stored!.userId!),
    }),
  ).toBeUndefined();
  expect(
    await processHotmartEvent({
      ...approved,
      id: randomUUID(),
      creation_date: approved.creation_date + 1000,
    }),
  ).toBe(staleHotmartEventResult);
});

test('recovery reopens a historical stale chargeback and clears the pending record', async () => {
  const approved = purchase();
  const code = approved.data.product.ucode;
  await map(code);
  await processHotmartEvent(approved);
  const id = randomUUID();
  await db.insert(s.hotmartEvents).values({
    id,
    event: 'PURCHASE_CHARGEBACK',
    transaction: approved.data.purchase.transaction,
    buyerEmail: approved.data.buyer.email,
    productUcode: code,
    productId: approved.data.product.id,
    eventVersion: approved.version,
    eventCreatedAt: new Date(approved.creation_date - 1000),
    result: staleHotmartEventResult,
  });

  expect((await getHotmartPendingState(approved.data.buyer.email, '1')).total).toBe(1);
  expect(await replayPendingHotmartEvents(code)).toEqual({ recovered: 1, failed: 0 });
  expect((await getHotmartPendingState(approved.data.buyer.email, '1')).total).toBe(0);
  expect(
    await db.query.hotmartPurchases.findFirst({
      where: eq(s.hotmartPurchases.transaction, approved.data.purchase.transaction),
    }),
  ).toMatchObject({ active: false });
});

test('the same event ID changes at most one purchase across concurrent deliveries', async () => {
  const first = purchase();
  const second = { ...purchase(), id: first.id };
  await map(first.data.product.ucode);
  await map(second.data.product.ucode);
  const results = await Promise.all([processHotmartEvent(first), processHotmartEvent(second)]);
  expect(results.toSorted()).toEqual(['Aviso já recebido.', 'Compra aprovada; acesso liberado.']);
  expect(
    await db.query.hotmartPurchases.findMany({
      where: inArray(s.hotmartPurchases.transaction, [
        first.data.purchase.transaction,
        second.data.purchase.transaction,
      ]),
    }),
  ).toHaveLength(1);
});

test('a pending event keeps its original identity while accepting missing purchase details', async () => {
  const original = purchase();
  const code = original.data.product.ucode;
  const undated = {
    ...original,
    data: {
      ...original.data,
      purchase: {
        transaction: original.data.purchase.transaction,
      },
    },
  };
  await map(code);
  expect(await processHotmartEvent(undated)).toBe('Compra sem data original; acesso não liberado.');
  const conflicting = {
    ...original,
    data: {
      ...original.data,
      purchase: {
        ...original.data.purchase,
        transaction: randomUUID(),
      },
    },
  };
  expect(await processHotmartEvent(conflicting)).toBe(
    'Aviso repetido com dados diferentes; acesso mantido.',
  );
  expect(
    await db.query.hotmartPurchases.findFirst({
      where: eq(s.hotmartPurchases.transaction, conflicting.data.purchase.transaction),
    }),
  ).toBeUndefined();
  expect(await processHotmartEvent(original)).toBe('Compra aprovada; acesso liberado.');
});
