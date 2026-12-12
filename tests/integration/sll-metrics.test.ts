import { randomUUID } from 'node:crypto';
import { afterAll, expect, test } from 'bun:test';
import { inArray } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  learningTracks,
  learningStages,
  learningModules,
  learningLessons,
  learningLessonProgress,
  userPresence,
  hotmartEvents,
  hotmartProductIds,
  hotmartProductMappings,
  hotmartPurchases,
  user,
} from '@/server/db/schema';
import { customMetricsPeriod, sllChannelReport } from '@/features/admin/sll-metrics';
import { getSllMetrics } from '@/features/admin/server/sll-metrics';
import { productIdentityConflict } from '@/features/hotmart/server/product-identity';

const combo = randomUUID();
const second = randomUUID();
const pending = randomUUID();
const codes = [combo, second, pending];
const buyer = randomUUID();
const email = buyer + '@example.invalid';
const id = 9814561;
const first = new Date('2024-12-01T03:00:00Z');
const earlier = new Date(first.getTime() - 1);
const last = new Date('2024-12-13T02:59:59Z');
const after = new Date('2024-12-13T03:00:00Z');

afterAll(async () => {
  await db.delete(hotmartEvents).where(inArray(hotmartEvents.productUcode, codes));
  await db.delete(hotmartPurchases).where(inArray(hotmartPurchases.productUcode, codes));
  await db
    .delete(hotmartProductMappings)
    .where(inArray(hotmartProductMappings.productUcode, codes));
  await db.delete(hotmartProductIds).where(inArray(hotmartProductIds.productId, [id, id + 1]));
  await db.delete(user).where(inArray(user.id, [buyer]));
  await db.$client.end();
});

test('SLL report reconciles transactions across offers, dates and rejected deliveries', async () => {
  const period = customMetricsPeriod('2024-12-01', '2024-12-12', after)!;
  await db.insert(user).values({ id: buyer, name: 'Metrics buyer', email });
  await db.insert(hotmartProductMappings).values([
    { productUcode: combo, access: 'sll' },
    { productUcode: combo, access: 'loja-pronta' },
  ]);
  await db.insert(hotmartProductIds).values([
    { productId: id, productUcode: second, access: 'sll', expert: 'pri' },
    { productId: id + 1, access: 'mentorship', expert: 'ze' },
  ]);
  const purchase = (transaction: string, productUcode: string, purchasedAt: Date) => ({
    transaction,
    productUcode,
    purchasedAt,
    buyerEmail: email,
    userId: buyer,
    productId: productUcode === second ? id : null,
    active: true,
    lastEventAt: purchasedAt,
  });
  await db
    .insert(hotmartPurchases)
    .values([
      purchase('prior', combo, earlier),
      purchase('current', combo, first),
      purchase('again', second, last),
      purchase('outside', combo, after),
    ]);
  const event = (
    transaction: string,
    productUcode: string,
    eventCreatedAt: Date,
    kind = 'PURCHASE_REFUNDED',
  ) => ({
    id: randomUUID(),
    transaction,
    productUcode,
    eventCreatedAt,
    buyerEmail: email,
    event: kind,
    result: 'OK',
  });
  await db.insert(hotmartEvents).values([
    event('prior', combo, first),
    event('prior', combo, last, 'PURCHASE_CHARGEBACK'),
    event('current', combo, last),
    event('current', combo, after, 'PURCHASE_CHARGEBACK'),
    event('again', combo, last), // mesmo código de transação, outro produto
    { ...event('again', second, last), productId: id + 2 },
    { ...event('again', second, last), result: productIdentityConflict },
    event('again', second, last, 'PURCHASE_PROTEST'),
    event('orphan', second, last),
    {
      ...event('missing', pending, last, 'PURCHASE_APPROVED'),
      orderedAt: first,
      productName: '/SLL',
    },
    { ...event('missing', pending, last, 'PURCHASE_COMPLETE'), orderedAt: first },
    event('missing', pending, last),
    event('boundary', combo, after),
    { ...event('old-order', combo, new Date('2024-12-14T03:00:00Z')), orderedAt: earlier },
    event('ambiguous', combo, last),
    event('ambiguous', second, last),
    event('undated', pending, last, 'PURCHASE_APPROVED'),
  ]);
  const metrics = await getSllMetrics(period);
  expect(metrics.total.people).toBe(1);
  expect(metrics.refunds[0]?.chargeback).toBe(false);
  expect(metrics.groups.refunded.people).toBe(1);
  expect(metrics.refunds.map((row) => row.transaction)).toEqual(['current']);
  expect(metrics.purchasesByDay.reduce((sum, row) => sum + row.count, 0)).toBe(2);
  expect(metrics.refundsInPeriod).toEqual({
    total: 3,
    fromEarlierPurchases: 1,
    fromPeriodPurchases: 1,
    unknown: 1,
  });
  expect(metrics.refundsByDay[0]?.count).toBe(1);
  expect(metrics.refundsByDay.at(-1)?.count).toBe(2);
  expect(metrics.products.find((row) => row.code === pending)).toMatchObject({
    areas: [],
    name: '/SLL',
    sales: 0,
    unrecorded: 2,
    refunds: 1,
    received: true,
  });
  expect(metrics.products.find((row) => row.code === combo)).toMatchObject({
    areas: ['loja-pronta', 'sll'],
    sales: 1,
    refunds: 2,
    conflicts: 2,
  });
  expect(metrics.products.find((row) => row.code === second)).toMatchObject({
    cohorts: [{ id: String(id), purchases: 1, pending: 1, returned: 0, chargebacks: 0 }],
    areas: ['sll'],
    sales: 1,
    refunds: 1,
    conflicts: 3,
    ids: [String(id)],
  });
  expect(metrics.products.find((row) => row.ids.includes(String(id + 1)))).toMatchObject({
    areas: ['mentorship'],
    code: null,
    received: false,
  });
  const later = await getSllMetrics(
    customMetricsPeriod('2024-12-13', '2024-12-13', new Date('2024-12-14T04:00:00Z'))!,
  );
  expect(later.refundsInPeriod.total).toBe(1);
  expect(later.refundsByDay[0]?.count).toBe(1);
  const onlyRefunds = await getSllMetrics(
    customMetricsPeriod('2024-12-14', '2024-12-14', new Date('2024-12-15T04:00:00Z'))!,
  );
  expect(onlyRefunds.total.people).toBe(0);
  expect(onlyRefunds.purchasesByDay[0]?.count).toBe(0);
  expect(onlyRefunds.refundsByDay[0]?.count).toBe(1);
  expect(onlyRefunds.refundsInPeriod.fromEarlierPurchases).toBe(1);
  expect(metrics.groups.refunded.entered).toBe(0);
  expect(metrics.lastPlaces.refunded).toEqual([{ label: 'Nunca entrou', count: 1 }]);
  const trackId = randomUUID();
  const stageId = randomUUID();
  const moduleId = randomUUID();
  const lessonId = randomUUID();
  try {
    await db
      .insert(learningTracks)
      .values({ id: trackId, kind: 'welcome', slug: trackId, title: 'Curso' });
    await db.insert(learningStages).values({ id: stageId, trackId, slug: 'etapa', title: 'Etapa' });
    await db
      .insert(learningModules)
      .values({ id: moduleId, stageId, slug: 'modulo', title: 'Módulo' });
    await db
      .insert(learningLessons)
      .values({ id: lessonId, moduleId, slug: 'aula', title: 'Aula' });
    await db
      .insert(learningLessonProgress)
      .values({ userId: buyer, lessonId, lastPositionSeconds: 45 });
    const progress = await getSllMetrics(period);
    expect(progress.groups.refunded.entered).toBe(1);
    expect(progress.lastPlaces.refunded).toEqual([{ label: 'Página não registrada', count: 1 }]);
    expect(progress.refunds[0]?.lessons[0]).toMatchObject({ seconds: 45, completed: false });
    await db.insert(userPresence).values({ userId: buyer, path: '/sll' });
    const presence = await getSllMetrics(period);
    expect(presence.groups.refunded.entered).toBe(1);
    expect(presence.lastPlaces.refunded).not.toEqual(progress.lastPlaces.refunded);
    expect(presence.lastPlaces.refunded).not.toEqual(metrics.lastPlaces.refunded);
  } finally {
    await db.delete(learningTracks).where(inArray(learningTracks.id, [trackId]));
  }
});

test('SLL channel report uses dated Hotmart orders without requiring access or replay', async () => {
  const code = randomUUID();
  codes.push(code);
  const event = (transaction: string, kind: string, when: Date, productId = 8383832) => ({
    id: randomUUID(),
    transaction,
    event: kind,
    productUcode: code,
    productId,
    orderedAt: first,
    eventCreatedAt: when,
    buyerEmail: email,
    result: 'Produto sem acesso configurado.',
  });
  await db
    .insert(hotmartEvents)
    .values([
      event('sll-pending', 'PURCHASE_PROTEST', last),
      event('sll-pending', 'PURCHASE_PROTEST', last),
      event('sll-pending', 'PURCHASE_APPROVED', first),
      event('sll-returned', 'PURCHASE_PROTEST', last),
      event('sll-returned', 'PURCHASE_REFUNDED', after),
      event('sll-returned', 'PURCHASE_PROTEST', new Date(after.getTime() + 1)),
      event('sll-card', 'PURCHASE_CHARGEBACK', last),
      event('sll-card', 'PURCHASE_REFUNDED', after),
      event('sll-closed', 'PURCHASE_PROTEST', last),
      event('sll-closed', 'PURCHASE_COMPLETE', after),
      event('sll-unpaid', 'PURCHASE_BILLET_PRINTED', first),
      event('sll-rejected', 'PURCHASE_PROTEST', last, 8286737),
      event('sll-rejected', 'PURCHASE_APPROVED', first),
      { ...event('sll-undated', 'PURCHASE_PROTEST', last), orderedAt: null },
      { ...event('sll-older', 'PURCHASE_PROTEST', first), orderedAt: earlier },
      { ...event('sll-outside', 'PURCHASE_APPROVED', after), orderedAt: after },
    ]);
  const metrics = await getSllMetrics(customMetricsPeriod('2024-12-01', '2024-12-12', after)!);
  const product = metrics.products.find((row) => row.code === code)!;
  expect(product.areas).toEqual([]);
  expect(product.sales).toBe(0);
  expect(product.cohorts[0]?.hasRequests).toBe(true);
  expect(sllChannelReport(product.cohorts).total).toEqual({
    purchases: 4,
    pending: 1,
    returned: 1,
    chargebacks: 1,
    affected: 3,
    rate: 75,
  });
  expect(metrics.refunds.some((row) => row.transaction.startsWith('sll-'))).toBe(false);
});
