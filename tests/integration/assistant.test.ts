import {
  publicationOfferFingerprint,
  type PublicationSelection,
} from '@/features/assistant/publication-selection';
import { env } from '@/config/env';
import { generateAssistantAdvice, readAssistantAdvice } from '@/features/assistant/server/advice';
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/server/db';
import {
  user,
  studentProducts,
  manualProductGrants,
  stores,
  shopeeConnections,
  supplierCatalog,
  supplierPublicationMappings,
  assistantJobs,
  assistantAdvice,
  assistantPublicationBatches,
  assistantPublicationItems,
  assistantPlaybooks,
  assistantPlans,
  learningTracks,
  learningStages,
  learningModules,
  learningLessons,
  sllPlanIntake,
  assistantPlanProgress,
  shopeeCollectionRuns,
  shopeeMetricSnapshots,
  assistantCategoryExperiments,
  session,
} from '@/server/db/schema';
import { shopeeConfigurationSchema, shopeeTokenOwner } from '@/features/shopee/authorization';
import { encryptShopeeToken } from '@/lib/shopee-protocol';
import { readShopeeResource } from '@/features/shopee/server/resources';
import { ShopeeApiError } from '@/features/shopee/server/client';
import { findListingsBySku } from '@/features/shopee/server/listing-search';
import { removeShopeeConnection } from '@/features/shopee/server/connection';
import {
  createAssistantPlan,
  archiveAssistantPlan,
  recordAssistantIntake,
  publishAssistantPlaybook,
  setAssistantTask,
  hasAssistantLessonReference,
} from '@/features/assistant/server/plans';
import {
  claimAssistantJob,
  MAX_INTERRUPTED_ATTEMPTS,
  processAssistantJob,
  createPublicationBatch,
  evaluatePublicationBatch,
  finishVariationPublication,
  reconcilePublicationItem,
} from '@/features/assistant/server/operations';
import { collectStoreMetrics, readStoreObservations } from '@/features/assistant/server/metrics';
import { readCategoryExperiments } from '@/features/assistant/server/experiments';
import { saveCategoryExperiment } from '@/features/assistant/server/experiment-write';
import { requestStoreCollection } from '@/features/assistant/server/collection-request';
import { starterPlaybooks, publicationPayloadSchema, DAY_MS } from '@/features/assistant/model';
import { buildProductVariations } from '@/features/assistant/supplier-offer';
import { availableSupplierProducts } from '@/features/assistant/server/catalog';
import { rejection, rejectionMessage } from '../support/rejection';

const ids: string[] = [];
const supplierId = `test-${randomUUID()}`;
const settings = {
  SHOPEE_PARTNER_ID: '123',
  SHOPEE_PARTNER_KEY: 'integration-only',
  SHOPEE_TOKEN_ENCRYPTION_KEY: 'cd'.repeat(32),
  SHOPEE_ENABLED: 'true',
  SHOPEE_PUBLICATION_ENABLED: 'true',
  SHOPEE_ENVIRONMENT: 'live',
  SHOPEE_PILOT_USER_IDS: '',
};
const previous = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
const config = shopeeConfigurationSchema.parse(settings);
let shopId = 8800000;
beforeAll(() => Object.assign(process.env, settings));
afterAll(async () => {
  for (const id of ids) await db.delete(user).where(eq(user.id, id));
  await db.delete(assistantPlaybooks).where(eq(assistantPlaybooks.title, supplierId));
  await db.delete(supplierCatalog).where(eq(supplierCatalog.supplierId, supplierId));
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) {
      delete process.env[key];
      continue;
    }
    process.env[key] = value;
  }
  await db.$client.end();
});
async function account(product: 'sll' | 'loja-pronta' = 'loja-pronta') {
  const id = randomUUID();
  ids.push(id);
  const shop = ++shopId;
  await db
    .insert(user)
    .values({ id, email: `${id}@example.invalid`, name: 'Integração', mustChangePassword: false });
  await db.insert(studentProducts).values({ userId: id, product });
  await db.insert(manualProductGrants).values({ userId: id, product });
  await db.insert(stores).values({ userId: id, phase: 5 });
  const owner = shopeeTokenOwner(id, shop, config);
  await db.insert(shopeeConnections).values({
    userId: id,
    shopId: shop,
    applicationId: 'live:123',
    accessTokenEncrypted: encryptShopeeToken(
      'local-access',
      config.SHOPEE_TOKEN_ENCRYPTION_KEY,
      owner,
    ),
    refreshTokenEncrypted: encryptShopeeToken(
      'local-refresh',
      config.SHOPEE_TOKEN_ENCRYPTION_KEY,
      owner,
    ),
    accessTokenExpiresAt: new Date(Date.now() + 3600_000),
  });
  return id;
}
const payload = (sku: string, category = 10) =>
  publicationPayloadSchema.parse({
    item_name: `Produto ${sku}`,
    description: 'Descrição conferida',
    category_id: category,
    item_sku: sku,
    original_price: 20,
    normal_stock: 2,
    weight: 0.2,
    condition: 'NEW',
    item_status: 'NORMAL',
    image: { image_id_list: ['image-id'] },
    dimension: { package_length: 10, package_width: 10, package_height: 10 },
    logistic_info: [{ logistic_id: 1, enabled: true, is_free: false }],
    brand: { brand_id: 0, original_brand_name: 'NoBrand' },
  });
async function catalog(id: string, count = 5) {
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, id));
  const keys: PublicationSelection[] = [];
  for (let i = 0; i < count; i++) {
    const sku = `${id}-${i}`;
    keys.push([
      supplierId,
      sku,
      publicationOfferFingerprint(payload(sku, i % 2 ? 20 : 10), {
        userId: id,
        shopId: connection!.shopId,
        applicationId: 'live:123',
        authorizationId: connection!.authorizationId,
      }),
    ]);
    const product = {
      supplierId,
      sku,
      title: `Produto ${sku}`,
      description: 'Descrição real importada',
      images: ['https://example.invalid/image.jpg'],
      costCents: 1000,
      priceCents: 2000,
      stock: 10,
      weightGrams: 200,
      dimensionsCm: { length: 10, width: 10, height: 10 },
      updatedAt: new Date().toISOString(),
      variants: [],
    };
    await db
      .insert(supplierCatalog)
      .values({ supplierId, sku, product, updatedAt: new Date(product.updatedAt) });
    await db.insert(supplierPublicationMappings).values({
      userId: id,
      supplierId,
      sku,
      shopId: connection!.shopId,
      applicationId: 'live:123',
      payload: payload(sku, i % 2 ? 20 : 10),
      confirmedBy: id,
    });
  }
  return keys;
}
const transport = (handler: (url: URL, init: RequestInit) => Response | Promise<Response>) =>
  ((input: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(handler(new URL(String(input)), init ?? {}))) as typeof fetch;
const envelope = (response: unknown) => Response.json({ error: '', response });
const emptyReads = (url: URL) => {
  if (url.pathname.endsWith('get_item_list')) return envelope({ item: [], has_next_page: false });
  throw new Error('Consulta inesperada');
};
async function nextPublish(id: string) {
  // A fila é global; cada teste consome apenas o que criou, deixando leituras futuras fora da janela.
  await db
    .update(assistantJobs)
    .set({ runAt: new Date(Date.now() + DAY_MS) })
    .where(and(eq(assistantJobs.userId, id), eq(assistantJobs.kind, 'collect')));
  return claimAssistantJob();
}

test('the supplier pilot lists and publishes offers only for the exact account and shop', async () => {
  const pilot = await account();
  const other = await account();
  const pilotKeys = await catalog(pilot);
  const otherKeys = await catalog(other);
  const [connection] = await db
    .select({ shopId: shopeeConnections.shopId })
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, pilot));
  const [otherConnection] = await db
    .select({ shopId: shopeeConnections.shopId })
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, other));
  const previousPilot = process.env.SHOPEE_SUPPLIER_PUBLICATION_PILOT;
  const previousPublication = process.env.SHOPEE_PUBLICATION_ENABLED;

  await createPublicationBatch(other, otherKeys, 'varied');
  const pendingOutsidePilot = await nextPublish(other);
  expect(pendingOutsidePilot?.userId).toBe(other);

  try {
    process.env.SHOPEE_SUPPLIER_PUBLICATION_PILOT = '{}';
    expect((await availableSupplierProducts(pilot, 'user')).status).toBe('preparing');

    process.env.SHOPEE_SUPPLIER_PUBLICATION_PILOT = JSON.stringify({
      userId: pilot,
      shopId: otherConnection!.shopId,
    });
    expect((await availableSupplierProducts(pilot, 'user')).status).toBe('preparing');
    expect(await rejectionMessage(createPublicationBatch(pilot, pilotKeys, 'varied'))).toContain(
      'publication-disabled',
    );

    process.env.SHOPEE_SUPPLIER_PUBLICATION_PILOT = JSON.stringify({
      userId: pilot,
      shopId: connection!.shopId,
    });
    expect((await availableSupplierProducts(other, 'admin')).status).toBe('preparing');
    expect(await rejectionMessage(createPublicationBatch(other, otherKeys, 'varied'))).toContain(
      'publication-disabled',
    );

    let callsOutsidePilot = 0;
    const fetcherOutsidePilot = transport(() => {
      callsOutsidePilot++;
      throw new Error('Unexpected Shopee request outside the pilot');
    });
    expect(await processAssistantJob(pendingOutsidePilot!, fetcherOutsidePilot)).toBe('blocked');
    expect(callsOutsidePilot).toBe(0);
    await db
      .update(assistantJobs)
      .set({ status: 'blocked' })
      .where(eq(assistantJobs.userId, other));

    process.env.SHOPEE_PUBLICATION_ENABLED = 'false';
    expect((await availableSupplierProducts(pilot, 'user')).products).toHaveLength(5);
    const batchId = await createPublicationBatch(pilot, pilotKeys, 'varied');
    let writes = 0;
    const fetcher = transport((url) => {
      expect(url.searchParams.get('shop_id')).toBe(String(connection!.shopId));
      return url.pathname.endsWith('add_item')
        ? envelope({ item_id: 9100 + ++writes })
        : emptyReads(url);
    });
    for (let i = 0; i < 5; i++) {
      const job = await nextPublish(pilot);
      expect(job?.userId).toBe(pilot);
      expect(await processAssistantJob(job!, fetcher)).toBe('completed');
    }

    const [batch] = await db
      .select({ status: assistantPublicationBatches.status })
      .from(assistantPublicationBatches)
      .where(eq(assistantPublicationBatches.id, batchId));
    expect(batch?.status).toBe('observing');
    expect(writes).toBe(5);
  } finally {
    if (previousPilot === undefined) {
      delete process.env.SHOPEE_SUPPLIER_PUBLICATION_PILOT;
    } else {
      process.env.SHOPEE_SUPPLIER_PUBLICATION_PILOT = previousPilot;
    }

    process.env.SHOPEE_PUBLICATION_ENABLED = previousPublication;
    for (const id of [pilot, other]) {
      await db
        .update(assistantJobs)
        .set({ status: 'completed' })
        .where(eq(assistantJobs.userId, id));
    }
  }
});

test('planos são versionados, idempotentes e o progresso só pertence à dona', async () => {
  const id = await account('sll');
  const other = await account('sll');
  const [track] = await db
    .insert(learningTracks)
    .values({
      kind: 'complementary_course',
      slug: randomUUID(),
      title: 'Fixture',
      expert: 'pri',
      status: 'published',
    })
    .returning();
  const [stage] = await db
    .insert(learningStages)
    .values({ trackId: track!.id, slug: 'stage', title: 'Fixture', status: 'published' })
    .returning();
  const [module] = await db
    .insert(learningModules)
    .values({ stageId: stage!.id, slug: 'module', title: 'Fixture', status: 'published' })
    .returning();
  const [lesson] = await db
    .insert(learningLessons)
    .values({ moduleId: module!.id, slug: 'lesson', title: 'Fixture', status: 'published' })
    .returning();
  const reference = lesson!.id;
  const book = { ...starterPlaybooks()[0]!, title: supplierId };
  book.actions[0]!.lessonId = reference;
  await db.update(learningTracks).set({ expert: 'ze' }).where(eq(learningTracks.id, track!.id));
  expect(await publishAssistantPlaybook(book, id, true)).toEqual([]);
  await db.update(learningTracks).set({ expert: 'pri' }).where(eq(learningTracks.id, track!.id));
  await publishAssistantPlaybook(book, id, true);
  const [left, right] = await Promise.all([
    createAssistantPlan(id, { storeAge: 'under_7_days', strategy: 'organic' }),
    createAssistantPlan(id, { storeAge: 'under_7_days', strategy: 'organic' }),
  ]);
  expect(left?.id).toBe(right?.id);
  expect(await setAssistantTask(other, left!.id, 'dia-1', true)).toBe(false);
  expect(await setAssistantTask(id, left!.id, 'inventada', true)).toBe(false);
  await setAssistantTask(id, left!.id, 'dia-1', true);
  await setAssistantTask(id, left!.id, 'dia-1', true);
  expect(
    await db.select().from(assistantPlanProgress).where(eq(assistantPlanProgress.planId, left!.id)),
  ).toHaveLength(1);
  await publishAssistantPlaybook(
    { ...book, actions: book.actions.map((row) => ({ ...row, title: 'Versão nova' })) },
    id,
    true,
  );
  expect(
    (await createAssistantPlan(id, { storeAge: 'under_7_days', strategy: 'organic' }))?.actions[0]
      ?.title,
  ).toBe(book.actions[0]!.title);
  expect(await hasAssistantLessonReference(id, reference)).toBe(true);
  expect(await hasAssistantLessonReference(other, reference)).toBe(false);
  expect(await recordAssistantIntake(id, 'over_7_days')).toBe(false);
  expect(await archiveAssistantPlan(id)).toBe(true);
  expect(await hasAssistantLessonReference(id, reference)).toBe(false);
  expect(await setAssistantTask(id, left!.id, 'dia-1', false)).toBe(false);
  const [archived] = await db.select().from(assistantPlans).where(eq(assistantPlans.id, left!.id));
  expect(archived?.active).toBe(false);
  expect(await recordAssistantIntake(id, 'exactly_7_days')).toBe(true);
  expect(
    await createAssistantPlan(id, { storeAge: 'exactly_7_days', strategy: 'organic' }),
  ).toBeNull();
  const [intake] = await db.select().from(sllPlanIntake).where(eq(sllPlanIntake.userId, id));
  expect(intake?.storeAge).toBe('exactly_7_days');
  await db.delete(manualProductGrants).where(eq(manualProductGrants.userId, id));
  expect(await archiveAssistantPlan(id)).toBe(false);
  expect(await recordAssistantIntake(id, 'over_7_days')).toBe(false);
  expect(
    await createAssistantPlan(id, { storeAge: 'under_7_days', strategy: 'organic' }),
  ).toBeNull();
  await db.delete(learningTracks).where(eq(learningTracks.id, track!.id));
});

test('leituras têm origem fixa, assinatura e erros externos sem tokens', async () => {
  const shop = { shopId: 123, accessToken: 'secret-never-echo' };
  await readShopeeResource(
    config,
    shop,
    '/api/v2/shop/get_shop_info',
    z.object({ shop_name: z.string() }),
    {},
    transport((url, init) => {
      expect(url.origin).toBe('https://partner.shopeemobile.com');
      expect(url.searchParams.get('sign')).toHaveLength(64);
      expect(init.redirect).toBe('error');
      expect(init.cache).toBe('no-store');
      return envelope({ shop_name: 'Loja' });
    }),
  );
  expect(
    await rejectionMessage(
      readShopeeResource(
        config,
        shop,
        '/api/v2/shop/get_shop_info',
        z.object({}),
        {},
        transport(() => Response.json({ error: 'bad', message: 'secret-never-echo' })),
      ),
    ),
  ).toContain('A Shopee não aceitou');
});

test('coleta pagina anúncios e guarda ausência sem zero; coleta parcial nunca vira atual', async () => {
  const id = await account('sll');
  const seen: number[] = [];
  const fetcher = transport((url) => {
    if (url.pathname.endsWith('get_item_list')) {
      const offset = Number(url.searchParams.get('offset'));
      seen.push(offset);
      return envelope(
        offset === 0
          ? { item: [{ item_id: 1 }], has_next_page: true, next_offset: 1 }
          : { item: [{ item_id: 2 }], has_next_page: false },
      );
    }
    if (url.pathname.endsWith('get_item_base_info'))
      return envelope({
        item_list: [
          { item_id: 1, item_name: 'Um', category_id: 10 },
          { item_id: 2, item_name: 'Dois', category_id: 20 },
        ],
      });
    return envelope({ item_list: [{ item_id: 1, views: 0, sale: 0 }, { item_id: 2 }] });
  });
  const runId = await collectStoreMetrics(id, config, fetcher);
  expect(seen).toEqual([0, 1]);
  const rows = await db
    .select()
    .from(shopeeMetricSnapshots)
    .where(eq(shopeeMetricSnapshots.runId, runId));
  expect(rows.find((row) => row.itemId === 1)).toMatchObject({
    views: 0,
    sales: 0,
    clicks: null,
    impressions: null,
  });
  expect(rows.find((row) => row.itemId === 2)?.views).toBeNull();
  await rejection(
    collectStoreMetrics(
      id,
      config,
      transport((url) =>
        url.pathname.endsWith('get_item_list')
          ? envelope({ item: [{ item_id: 1 }], has_next_page: false })
          : envelope({ item_list: [] }),
      ),
    ),
  );
  const data = await readStoreObservations(id);
  expect(data.status).toBe('stale');
  expect(data.items).toHaveLength(2);
  const [completed] = await db
    .select()
    .from(shopeeCollectionRuns)
    .where(eq(shopeeCollectionRuns.id, runId));
  await db.insert(shopeeCollectionRuns).values(
    Array.from({ length: 100 }, (_, index) => ({
      userId: id,
      shopId: completed!.shopId,
      applicationId: completed!.applicationId,
      authorizationId: completed!.authorizationId,
      status: 'failed' as const,
      startedAt: new Date(completed!.startedAt.getTime() + 1000 + index),
    })),
  );
  const fallback = await readStoreObservations(id);
  expect(fallback.status).toBe('stale');
  expect(fallback.runs.find((run) => run.status === 'completed')?.id).toBe(runId);
  expect(fallback.items).toEqual(data.items);
  const other = await account('sll');
  expect((await readStoreObservations(other)).items).toEqual([]);
});

test('store observations and advice stay within the current Shopee authorization', async () => {
  const id = await account('sll');
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, id));
  if (!connection) {
    throw new Error('The observation fixture has no connection.');
  }

  const previousKey = env.OPENAI_API_KEY;
  env.OPENAI_API_KEY = 'integration-only';
  const fetcher = transport(() => {
    throw new Error('Advice must not send data from an earlier authorization.');
  });
  const scope = {
    userId: id,
    shopId: connection.shopId,
    applicationId: connection.applicationId,
    status: 'completed' as const,
  };
  const oldId = randomUUID();
  const currentId = randomUUID();
  const newAuthorization = randomUUID();
  try {
    await db.insert(shopeeCollectionRuns).values({ ...scope, id: oldId });
    await db
      .insert(shopeeMetricSnapshots)
      .values({ runId: oldId, itemId: 1, title: 'Earlier listing', categoryId: 10, views: 2 });
    expect((await readStoreObservations(id)).items).toHaveLength(1);
    expect(await generateAssistantAdvice(id, fetcher)).toBe('collect');
    await db
      .update(shopeeCollectionRuns)
      .set({ authorizationId: connection.authorizationId })
      .where(eq(shopeeCollectionRuns.id, oldId));
    await db
      .update(shopeeConnections)
      .set({ authorizationId: newAuthorization })
      .where(eq(shopeeConnections.userId, id));
    expect(await readStoreObservations(id)).toMatchObject({
      status: 'pending',
      runs: [],
      items: [],
      windows: [],
    });
    expect(await generateAssistantAdvice(id, fetcher)).toBe('collect');

    await db.insert(shopeeCollectionRuns).values({
      ...scope,
      id: currentId,
      authorizationId: newAuthorization,
      startedAt: new Date(Date.now() - 1000),
    });
    await db
      .insert(shopeeMetricSnapshots)
      .values({ runId: currentId, itemId: 1, title: 'Current listing', categoryId: 10, views: 12 });
    expect(await readStoreObservations(id)).toMatchObject({
      status: 'ready',
      items: [{ title: 'Current listing' }],
      windows: [],
    });
    expect(await db.select().from(assistantAdvice).where(eq(assistantAdvice.userId, id))).toEqual(
      [],
    );
  } finally {
    env.OPENAI_API_KEY = previousKey;
  }
});

test('manual collection is deduplicated per authorization and stale jobs do not contact Shopee', async () => {
  const userId = await account('sll');
  const actor = { userId, sessionId: randomUUID() };
  await db.insert(session).values({
    id: actor.sessionId,
    userId,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + DAY_MS),
  });
  const [connection] = await db
    .select({ authorizationId: shopeeConnections.authorizationId })
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, userId));
  if (!connection) {
    throw new Error('The collection fixture has no connection.');
  }

  expect(await Promise.all([requestStoreCollection(actor), requestStoreCollection(actor)])).toEqual(
    [true, true],
  );
  const [original] = await db.select().from(assistantJobs).where(eq(assistantJobs.userId, userId));
  expect(original).toMatchObject({
    kind: 'collect',
    collectionAuthorizationId: connection.authorizationId,
  });
  const replacement = randomUUID();
  await db
    .update(shopeeConnections)
    .set({ authorizationId: replacement, accessTokenExpiresAt: new Date(0) })
    .where(eq(shopeeConnections.userId, userId));
  expect(await requestStoreCollection(actor)).toBe(true);
  const queued = await db.select().from(assistantJobs).where(eq(assistantJobs.userId, userId));
  expect(
    queued.map(({ collectionAuthorizationId }) => collectionAuthorizationId).toSorted(),
  ).toEqual([connection.authorizationId, replacement].toSorted());

  if (!original) {
    throw new Error('The original collection was not queued.');
  }

  const [stale] = await db
    .update(assistantJobs)
    .set({ status: 'running', attempts: 1, leaseUntil: new Date(Date.now() + DAY_MS) })
    .where(eq(assistantJobs.id, original.id))
    .returning();
  if (!stale) {
    throw new Error('The original collection was not claimed.');
  }

  let calls = 0;
  expect(
    await processAssistantJob(
      stale,
      transport(() => {
        calls++;
        throw new Error('An obsolete collection contacted the provider.');
      }),
    ),
  ).toBe('blocked');
  expect(calls).toBe(0);
  expect(
    await db.select().from(shopeeCollectionRuns).where(eq(shopeeCollectionRuns.userId, userId)),
  ).toEqual([]);
  await db.delete(session).where(eq(session.id, actor.sessionId));
  expect(await requestStoreCollection(actor)).toBe(false);
  await db.delete(assistantJobs).where(eq(assistantJobs.userId, userId));
});

test.each(['duplicate details', 'foreign counters', 'reconnected', 'access revoked'] as const)(
  'a collection discards staged snapshots after %s',
  async (scenario) => {
    const id = await account('sll');
    const listings = Array.from({ length: 51 }, (_, index) => index + 1);
    await rejection(
      collectStoreMetrics(
        id,
        config,
        transport(async (url) => {
          if (url.pathname.endsWith('get_item_list')) {
            return envelope({
              item: listings.map((item_id) => ({ item_id })),
              has_next_page: false,
            });
          }

          const items = url.searchParams.get('item_id_list')!.split(',').map(Number);
          if (url.pathname.endsWith('get_item_base_info')) {
            const rows = items.map((item_id) => ({ item_id, item_name: 'Listing' }));
            return envelope({
              item_list:
                items[0] === 51 && scenario === 'duplicate details' ? [rows[0], rows[0]] : rows,
            });
          }

          if (items[0] === 51 && scenario === 'reconnected') {
            await db
              .update(shopeeConnections)
              .set({ authorizationId: randomUUID() })
              .where(eq(shopeeConnections.userId, id));
          }

          if (items[0] === 51 && scenario === 'access revoked') {
            await db.delete(manualProductGrants).where(eq(manualProductGrants.userId, id));
          }

          return envelope({
            item_list: items[0] === 51 && scenario === 'foreign counters' ? [{ item_id: 52 }] : [],
          });
        }),
      ),
    );
    const [run] = await db
      .select()
      .from(shopeeCollectionRuns)
      .where(eq(shopeeCollectionRuns.userId, id));
    expect(run?.status).toBe('failed');
    expect(
      await db.select().from(shopeeMetricSnapshots).where(eq(shopeeMetricSnapshots.runId, run!.id)),
    ).toEqual([]);
  },
);

test('an incomplete listing traversal keeps the last complete metrics and blocks publication', async () => {
  const userId = await account();
  const initial = await collectStoreMetrics(
    userId,
    config,
    transport((url) => {
      if (url.pathname.endsWith('get_item_list')) {
        return envelope({ item: [{ item_id: 1 }], has_next_page: false, total_count: 1 });
      }

      return envelope({ item_list: [{ item_id: 1, item_name: 'Previous listing', views: 5 }] });
    }),
  );
  const incomplete = transport((url) => {
    if (url.pathname.endsWith('get_item_list')) {
      return envelope({ has_next_page: false, total_count: 1 });
    }

    throw new Error('An incomplete terminal page should stop before another API call.');
  });
  expect(await rejection(collectStoreMetrics(userId, config, incomplete))).toMatchObject({
    reason: 'response',
  });
  const observations = await readStoreObservations(userId);
  expect(observations.status).toBe('stale');
  expect(observations.items).toMatchObject([{ itemId: 1, title: 'Previous listing' }]);
  const runs = await db
    .select()
    .from(shopeeCollectionRuns)
    .where(eq(shopeeCollectionRuns.userId, userId));
  expect(runs.find(({ id }) => id === initial)).toMatchObject({ status: 'completed' });
  expect(runs.find(({ id }) => id !== initial)).toMatchObject({
    status: 'failed',
    failure: 'response',
  });

  await createPublicationBatch(userId, await catalog(userId), 'varied');
  const job = await nextPublish(userId);
  expect(job).toMatchObject({ userId, kind: 'publish' });
  const sent: string[] = [];
  const guarded = ((input: URL, init: RequestInit) => {
    sent.push(input.pathname);
    return incomplete(input, init);
  }) as typeof fetch;
  expect(await processAssistantJob(job!, guarded)).toBe('blocked');
  expect(sent).toEqual(['/api/v2/product/get_item_list']);
  const failedJob = await db.query.assistantJobs.findFirst({
    where: eq(assistantJobs.id, job!.id),
  });
  expect(failedJob).toMatchObject({ status: 'blocked', failure: 'response' });
  await db.delete(assistantJobs).where(eq(assistantJobs.userId, userId));
});

test('seleção exige cinco, categoria compatível e catálogo atual; repetição retorna o mesmo lote', async () => {
  const id = await account();
  const keys = await catalog(id);
  expect(await rejectionMessage(createPublicationBatch(id, keys.slice(1), 'varied'))).toContain(
    'selection',
  );
  expect(await rejectionMessage(createPublicationBatch(id, keys, 'niche'))).toContain('categories');
  const [a, b] = await Promise.all([
    createPublicationBatch(id, keys, 'varied'),
    createPublicationBatch(id, keys, 'varied'),
  ]);
  expect(a).toBe(b);
  expect(
    await db
      .select()
      .from(assistantPublicationItems)
      .where(eq(assistantPublicationItems.batchId, a)),
  ).toHaveLength(5);
  // Não deixa esses jobs interferirem nos próximos testes da fila.
  await db
    .update(assistantJobs)
    .set({ runAt: new Date(Date.now() + DAY_MS) })
    .where(eq(assistantJobs.userId, id));
  const stale = await account();
  const staleKeys = await catalog(stale);
  const [row] = await db
    .select()
    .from(supplierCatalog)
    .where(eq(supplierCatalog.sku, staleKeys[0]![1]));
  await db
    .update(supplierCatalog)
    .set({ product: { ...row!.product, updatedAt: new Date(Date.now() - DAY_MS).toISOString() } })
    .where(eq(supplierCatalog.sku, staleKeys[0]![1]));
  expect(await rejectionMessage(createPublicationBatch(stale, staleKeys, 'varied'))).toContain(
    'catalog-stale',
  );
});

test('cinco confirmações iniciam o relógio uma só vez; reprocessar não envia outro anúncio', async () => {
  const id = await account();
  const keys = await catalog(id);
  const batchId = await createPublicationBatch(id, keys, 'varied');
  let writes = 0;
  const fetcher = transport((url) =>
    url.pathname.endsWith('add_item') ? envelope({ item_id: 9000 + ++writes }) : emptyReads(url),
  );
  for (let i = 0; i < 5; i++) {
    const job = await nextPublish(id);
    expect(job?.userId).toBe(id);
    expect(await processAssistantJob(job!, fetcher)).toBe('completed');
    if (i === 0) {
      await processAssistantJob(job!, fetcher);
      expect(writes).toBe(1);
      expect(
        (
          await db
            .select()
            .from(assistantPublicationBatches)
            .where(eq(assistantPublicationBatches.id, batchId))
        )[0]?.publishedAt,
      ).toBeNull();
    }
  }
  const [batch] = await db
    .select()
    .from(assistantPublicationBatches)
    .where(eq(assistantPublicationBatches.id, batchId));
  expect(batch?.status).toBe('observing');
  expect(batch?.publishedAt).toBeInstanceOf(Date);
  expect(writes).toBe(5);
  const [evaluation] = await db
    .select()
    .from(assistantJobs)
    .where(and(eq(assistantJobs.userId, id), eq(assistantJobs.kind, 'evaluate')));
  expect(evaluation!.runAt.getTime() - batch!.publishedAt!.getTime()).toBe(5 * DAY_MS);
  await db
    .update(assistantJobs)
    .set({ runAt: new Date(Date.now() + 10 * DAY_MS) })
    .where(eq(assistantJobs.userId, id));
});

test('timeout de publicação não reenvia; conciliação recupera o último anúncio e o relógio', async () => {
  const id = await account();
  const keys = await catalog(id);
  const batchId = await createPublicationBatch(id, keys, 'varied');
  const items = await db
    .select()
    .from(assistantPublicationItems)
    .where(eq(assistantPublicationItems.batchId, batchId));
  const target = items[0]!;
  for (const [index, item] of items.slice(1).entries()) {
    await db
      .update(assistantPublicationItems)
      .set({ status: 'published', itemId: 7100 + index, publishedAt: new Date() })
      .where(eq(assistantPublicationItems.id, item.id));
    await db
      .update(assistantJobs)
      .set({ status: 'completed' })
      .where(eq(assistantJobs.deduplicationKey, `publish:${item.id}`));
  }
  const job = await claimAssistantJob();
  let writes = 0;
  expect(
    await processAssistantJob(
      job!,
      transport((url) => {
        if (url.pathname.endsWith('add_item')) {
          writes++;
          throw new Error('timeout');
        }
        return emptyReads(url);
      }),
    ),
  ).toBe('unknown');
  expect(
    (
      await db
        .select()
        .from(assistantPublicationItems)
        .where(eq(assistantPublicationItems.id, target.id))
    )[0]?.status,
  ).toBe('unknown');
  expect(await claimAssistantJob()).toBeNull();
  expect(writes).toBe(1);
  const result = await reconcilePublicationItem(
    id,
    target.id,
    transport((url) =>
      url.pathname.endsWith('get_item_list')
        ? envelope({
            item: url.searchParams.get('item_status') === 'NORMAL' ? [{ item_id: 9999 }] : [],
            has_next_page: false,
          })
        : envelope({
            item_list: [
              {
                item_id: 9999,
                item_sku: target.sku,
                item_name: target.payload.item_name,
                item_status: 'NORMAL',
              },
            ],
          }),
    ),
  );
  expect(result.status).toBe('matched');
  expect(
    (
      await db
        .select()
        .from(assistantPublicationBatches)
        .where(eq(assistantPublicationBatches.id, batchId))
    )[0]?.status,
  ).toBe('observing');
  await db
    .update(assistantJobs)
    .set({ runAt: new Date(Date.now() + 10 * DAY_MS) })
    .where(eq(assistantJobs.userId, id));
});

test('reinício de worker marca escrita como incerta e recupera somente leituras', async () => {
  const id = await account();
  const past = new Date(Date.now() - 1000);
  await db.insert(assistantJobs).values([
    {
      userId: id,
      kind: 'publish',
      deduplicationKey: randomUUID(),
      status: 'running',
      runAt: past,
    },
    {
      userId: id,
      kind: 'collect',
      deduplicationKey: randomUUID(),
      status: 'running',
      leaseUntil: past,
      runAt: past,
    },
  ]);
  const claimed = await claimAssistantJob();
  expect(claimed?.kind).toBe('collect');
  expect(claimed?.attempts).toBe(1);
  expect(
    (
      await db
        .select()
        .from(assistantJobs)
        .where(and(eq(assistantJobs.userId, id), eq(assistantJobs.kind, 'publish')))
    )[0]?.status,
  ).toBe('unknown');
  await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
});

test('concurrent workers claim only one collection per account and recover missing leases', async () => {
  const userId = await account('sll');
  const otherUserId = await account('sll');
  const due = new Date(Date.now() - 300_000);
  const [first, second, other] = await db
    .insert(assistantJobs)
    .values([
      { userId, kind: 'collect', deduplicationKey: randomUUID(), runAt: due },
      { userId, kind: 'collect', deduplicationKey: randomUUID(), runAt: due },
      {
        userId: otherUserId,
        kind: 'collect',
        deduplicationKey: randomUUID(),
        runAt: new Date(due.getTime() + 1000),
      },
    ])
    .returning();
  const claims = await Promise.all([claimAssistantJob(), claimAssistantJob()]);
  const owned = claims.filter((job) => job?.userId === userId);
  expect(owned).toHaveLength(1);
  const claimed = owned[0]!;
  const waiting = claimed.id === first!.id ? second! : first!;
  const otherClaim =
    claims.find((job) => job?.userId === otherUserId) ?? (await claimAssistantJob());
  expect(otherClaim?.id).toBe(other!.id);
  expect(await claimAssistantJob()).toBeNull();

  await db
    .update(assistantJobs)
    .set({ leaseUntil: null, runAt: new Date(due.getTime() - 1000) })
    .where(eq(assistantJobs.id, claimed.id));
  expect(await claimAssistantJob()).toMatchObject({ id: claimed.id, attempts: 2 });

  await db
    .update(assistantJobs)
    .set({ status: 'completed' })
    .where(eq(assistantJobs.id, claimed.id));
  expect(await claimAssistantJob()).toMatchObject({ id: waiting.id, attempts: 1 });
  await db.delete(assistantJobs).where(eq(assistantJobs.userId, userId));
  await db.delete(assistantJobs).where(eq(assistantJobs.userId, otherUserId));
});

test('a manual refresh preserves the next periodic collection and retries can coexist with it', async () => {
  const userId = await account('sll');
  const actor = { userId, sessionId: randomUUID() };
  await db.insert(session).values({
    id: actor.sessionId,
    userId,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + DAY_MS),
  });
  const [connection] = await db
    .select({ authorizationId: shopeeConnections.authorizationId })
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, userId));
  const nextRunAt = new Date(Date.now() + DAY_MS);
  const [periodic] = await db
    .insert(assistantJobs)
    .values({
      userId,
      kind: 'collect',
      recurringCollection: true,
      collectionAuthorizationId: connection!.authorizationId,
      deduplicationKey: randomUUID(),
      runAt: nextRunAt,
    })
    .returning();

  expect(await requestStoreCollection(actor)).toBe(true);
  const manual = await claimAssistantJob();
  expect(manual).toMatchObject({ userId, recurringCollection: false });
  expect(await processAssistantJob(manual!, transport(emptyReads))).toBe('completed');
  const pending = await db
    .select()
    .from(assistantJobs)
    .where(and(eq(assistantJobs.userId, userId), eq(assistantJobs.status, 'pending')));
  expect(pending.map(({ id, runAt }) => ({ id, runAt }))).toEqual([
    { id: periodic!.id, runAt: nextRunAt },
  ]);

  await db
    .update(assistantJobs)
    .set({ runAt: new Date(0) })
    .where(eq(assistantJobs.id, periodic!.id));
  const claimed = await claimAssistantJob();
  expect(claimed?.id).toBe(periodic!.id);
  const [successor] = await db
    .insert(assistantJobs)
    .values({
      userId,
      kind: 'collect',
      recurringCollection: true,
      collectionAuthorizationId: connection!.authorizationId,
      deduplicationKey: randomUUID(),
      runAt: nextRunAt,
    })
    .returning();
  const duplicate = await db
    .insert(assistantJobs)
    .values({
      userId,
      kind: 'collect',
      recurringCollection: true,
      collectionAuthorizationId: connection!.authorizationId,
      deduplicationKey: randomUUID(),
      runAt: nextRunAt,
    })
    .onConflictDoNothing()
    .returning();
  expect(duplicate).toEqual([]);

  await db
    .update(assistantJobs)
    .set({ leaseUntil: new Date(0) })
    .where(eq(assistantJobs.id, periodic!.id));
  const retried = await claimAssistantJob();
  expect(retried).toMatchObject({ id: periodic!.id, attempts: 2, recurringCollection: false });
  expect(await processAssistantJob(retried!, transport(emptyReads))).toBe('completed');
  const remaining = await db
    .select()
    .from(assistantJobs)
    .where(and(eq(assistantJobs.userId, userId), eq(assistantJobs.status, 'pending')));
  expect(remaining.map(({ id }) => id)).toEqual([successor!.id]);
  await db.delete(assistantJobs).where(eq(assistantJobs.userId, userId));
});

test('overlapping exhausted legacy jobs leave one pending periodic collection', async () => {
  const userId = await account('sll');
  const expired = {
    userId,
    kind: 'collect' as const,
    status: 'running' as const,
    attempts: MAX_INTERRUPTED_ATTEMPTS,
    leaseUntil: new Date(0),
    runAt: new Date(0),
  };
  await db.insert(assistantJobs).values([
    { ...expired, deduplicationKey: randomUUID() },
    { ...expired, deduplicationKey: randomUUID() },
  ]);
  expect(await Promise.all([claimAssistantJob(), claimAssistantJob()])).toEqual([null, null]);
  const jobs = await db.select().from(assistantJobs).where(eq(assistantJobs.userId, userId));
  expect(jobs.filter((job) => job.status === 'blocked')).toHaveLength(2);
  expect(jobs.filter((job) => job.status === 'pending')).toMatchObject([
    { recurringCollection: true, collectionAuthorizationId: null },
  ]);
  await db.delete(assistantJobs).where(eq(assistantJobs.userId, userId));
});

test('leitura interrompida volta à fila só até o teto de tentativas', async () => {
  const id = await account();
  const past = new Date(Date.now() - 1000);
  const [job] = await db
    .insert(assistantJobs)
    .values({
      userId: id,
      kind: 'collect',
      deduplicationKey: randomUUID(),
      status: 'running',
      attempts: MAX_INTERRUPTED_ATTEMPTS - 1,
      leaseUntil: past,
      runAt: past,
    })
    .returning();
  // Uma a menos que o teto: volta pra fila e é pega de novo.
  const retried = await claimAssistantJob();
  expect(retried?.id).toBe(job!.id);
  expect(retried?.attempts).toBe(MAX_INTERRUPTED_ATTEMPTS);
  await db.update(assistantJobs).set({ leaseUntil: past }).where(eq(assistantJobs.id, job!.id));
  // No teto: para como bloqueada e a próxima coleta fica agendada.
  expect((await claimAssistantJob())?.id).not.toBe(job!.id);
  const rows = await db.select().from(assistantJobs).where(eq(assistantJobs.userId, id));
  const stopped = rows.find((row) => row.id === job!.id);
  expect(stopped?.status).toBe('blocked');
  expect(stopped?.failure).toBe('interrupted');
  const next = rows.find((row) => row.id !== job!.id && row.kind === 'collect');
  expect(next?.status).toBe('pending');
  expect(next!.runAt.getTime()).toBeGreaterThan(Date.now());
  await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
});

test('evaluation requires five complete days and category comparisons belong to the account', async () => {
  const id = await account();
  const keys = await catalog(id);
  const batchId = await createPublicationBatch(id, keys, 'varied');
  await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
  const started = new Date(Date.now() - 6 * DAY_MS);
  await db
    .update(assistantPublicationBatches)
    .set({ status: 'observing', publishedAt: started })
    .where(eq(assistantPublicationBatches.id, batchId));
  const items = await db
    .select()
    .from(assistantPublicationItems)
    .where(eq(assistantPublicationItems.batchId, batchId));
  for (const [index, item] of items.entries())
    await db
      .update(assistantPublicationItems)
      .set({ status: 'published', itemId: 8000 + index, publishedAt: started })
      .where(eq(assistantPublicationItems.id, item.id));
  expect((await evaluatePublicationBatch(id, batchId))?.status).toBe('insufficient');
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, id));
  const runs = [];
  for (const [index, time] of [started, new Date(started.getTime() + 5 * DAY_MS)].entries()) {
    const [run] = await db
      .insert(shopeeCollectionRuns)
      .values({
        userId: id,
        shopId: connection!.shopId,
        applicationId: 'live:123',
        status: 'completed',
        startedAt: time,
        completedAt: time,
      })
      .returning();
    runs.push(run!);
    await db.insert(shopeeMetricSnapshots).values(
      items.map((item, i) => ({
        runId: run!.id,
        itemId: 8000 + i,
        title: item.payload.item_name,
        categoryId: item.payload.category_id,
        views: index ? 200 + i * 10 : 0,
        sales: 0,
      })),
    );
  }
  const last = runs.at(-1)!;
  await db
    .update(shopeeCollectionRuns)
    .set({ completedAt: new Date(Date.now() + DAY_MS) })
    .where(eq(shopeeCollectionRuns.id, last.id));
  expect((await evaluatePublicationBatch(id, batchId))?.status).toBe('insufficient');
  await db
    .update(shopeeCollectionRuns)
    .set({ completedAt: last.startedAt })
    .where(eq(shopeeCollectionRuns.id, last.id));
  expect((await evaluatePublicationBatch(id, batchId))?.status).toBe('ready');
  await db.insert(assistantCategoryExperiments).values({
    userId: id,
    shopId: connection!.shopId,
    applicationId: 'live:123',
    leftItemId: 8000,
    rightItemId: 8001,
    baselineRunId: runs[0]!.id,
  });
  expect((await readCategoryExperiments(id))[0]?.result.status).toBe('compared');
  const futureRun = randomUUID();
  await db.insert(shopeeCollectionRuns).values({
    id: futureRun,
    userId: id,
    shopId: connection!.shopId,
    applicationId: 'live:123',
    status: 'completed',
    startedAt: new Date(Date.now() - 100),
    completedAt: new Date(Date.now() + DAY_MS),
  });
  expect((await readCategoryExperiments(id))[0]?.result.status).toBe('compared');
  const other = await account('sll');
  expect(await readCategoryExperiments(other)).toEqual([]);
  expect(await rejectionMessage(evaluatePublicationBatch(other, batchId))).toContain('batch');
  // A troca de categoria no meio invalida, mesmo se a categoria final voltar à original.
  const [middle] = await db
    .insert(shopeeCollectionRuns)
    .values({
      userId: id,
      shopId: connection!.shopId,
      applicationId: 'live:123',
      status: 'completed',
      startedAt: new Date(started.getTime() + DAY_MS),
    })
    .returning();
  await db.insert(shopeeMetricSnapshots).values([
    { runId: middle!.id, itemId: 8000, title: 'Alterado', categoryId: 55, views: 100 },
    { runId: middle!.id, itemId: 8001, title: 'Dois', categoryId: 20, views: 100 },
  ]);
  expect((await readCategoryExperiments(id))[0]?.result.status).toBe('incomparable');
});

test('category experiment creation rechecks live access and the initiating connection under contention', async () => {
  const userId = await account('sll');
  const actor = { userId, sessionId: randomUUID() };
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, userId));
  if (!connection) {
    throw new Error('The experiment fixture has no connection.');
  }

  await db.insert(session).values({
    id: actor.sessionId,
    userId,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + DAY_MS),
  });
  const [baseline] = await db
    .insert(shopeeCollectionRuns)
    .values({
      userId,
      shopId: connection.shopId,
      applicationId: connection.applicationId,
      status: 'completed',
      startedAt: new Date(Date.now() - 2_000),
      completedAt: new Date(Date.now() - 1_000),
    })
    .returning({ id: shopeeCollectionRuns.id });
  if (!baseline) {
    throw new Error('The experiment fixture has no baseline.');
  }

  await db.insert(shopeeMetricSnapshots).values(
    [11, 12].map((itemId) => ({
      runId: baseline.id,
      itemId,
      categoryId: itemId,
      title: 'Listing',
    })),
  );
  const selection = { left: 11, right: 12, minViews: 100 };
  const blocker = await db.$client.connect();
  const whileQueued = async (change: () => Promise<unknown>) => {
    await blocker.query('begin');
    await blocker.query('select pg_advisory_xact_lock(hashtext($1))', [
      `assistant-experiment:${userId}`,
    ]);
    const {
      rows: [backend],
    } = await blocker.query<{ pid: number }>('select pg_backend_pid() as pid');
    const pending = saveCategoryExperiment(actor, selection);
    try {
      let waiting = false;
      for (let check = 0; check < 100 && !waiting; check++) {
        const result = await blocker.query(
          'select 1 from pg_stat_activity where wait_event = $1 and $2 = any(pg_blocking_pids(pid))',
          ['advisory', backend?.pid],
        );
        waiting = result.rows.length > 0;
        if (!waiting) {
          await Bun.sleep(10);
        }
      }

      expect(waiting).toBe(true);
      await change();
    } finally {
      await blocker.query('rollback');
      await pending;
    }

    return pending;
  };
  try {
    expect(
      await whileQueued(() =>
        db
          .update(shopeeConnections)
          .set({ authorizationId: randomUUID() })
          .where(eq(shopeeConnections.userId, userId)),
      ),
    ).toBe(false);
    expect(
      await whileQueued(() =>
        db.delete(manualProductGrants).where(eq(manualProductGrants.userId, userId)),
      ),
    ).toBe(false);
    await db.insert(manualProductGrants).values({ userId, product: 'sll' });
    expect(
      await whileQueued(async () => {
        await db
          .update(manualProductGrants)
          .set({ expiresAt: new Date(Date.now() + 200) })
          .where(eq(manualProductGrants.userId, userId));
        await Bun.sleep(250);
      }),
    ).toBe(false);
    await db
      .update(manualProductGrants)
      .set({ expiresAt: null })
      .where(eq(manualProductGrants.userId, userId));
    expect(
      await whileQueued(() =>
        db
          .update(session)
          .set({ impersonatedBy: 'staff-fixture' })
          .where(eq(session.id, actor.sessionId)),
      ),
    ).toBe(false);
    await db.update(session).set({ impersonatedBy: null }).where(eq(session.id, actor.sessionId));
    expect(
      await Promise.all([
        saveCategoryExperiment(actor, selection),
        saveCategoryExperiment(actor, selection),
      ]),
    ).toEqual([true, true]);
    const experiments = await db
      .select()
      .from(assistantCategoryExperiments)
      .where(eq(assistantCategoryExperiments.userId, userId));
    expect(experiments).toHaveLength(1);
    expect(experiments[0]).toMatchObject({
      baselineRunId: baseline.id,
      leftItemId: 11,
      rightItemId: 12,
      minViews: 100,
    });
  } finally {
    blocker.release();
  }
});

test('shared listing history keeps each experiment baseline and separates views from CTR resets', async () => {
  const id = await account();
  const [connection] = await db
    .select({ shopId: shopeeConnections.shopId })
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, id));
  if (!connection) {
    throw new Error('The category comparison fixture has no shop.');
  }

  const scope = { userId: id, shopId: connection.shopId, applicationId: 'live:123' };
  const times = [3, 2, 1].map((days) => new Date(Date.now() - days * DAY_MS));
  const [before, middle, after] = await db
    .insert(shopeeCollectionRuns)
    .values(
      times.map((time) => ({
        ...scope,
        status: 'completed' as const,
        startedAt: time,
        completedAt: time,
      })),
    )
    .returning({ id: shopeeCollectionRuns.id });
  if (!before || !middle || !after) {
    throw new Error('The category comparison fixture has incomplete runs.');
  }

  await db.insert(shopeeMetricSnapshots).values(
    [before, middle, after].flatMap(({ id: runId }, index) =>
      [11, 12].map((itemId) => ({
        runId,
        itemId,
        categoryId: itemId,
        title: 'Listing',
        views: index * (itemId === 11 ? 150 : 200),
        impressions: 1000 + index * 1000,
        clicks: itemId === 11 ? [100, 20, 120][index]! : index * 100,
      })),
    ),
  );
  await db.insert(assistantCategoryExperiments).values(
    [before, middle].map(({ id: baselineRunId }) => ({
      ...scope,
      leftItemId: 11,
      rightItemId: 12,
      baselineRunId,
      minViews: 100,
    })),
  );

  const results = await readCategoryExperiments(id);
  expect(results.find(({ baselineRunId }) => baselineRunId === before.id)?.result).toMatchObject({
    status: 'compared',
    preferredItemId: 12,
    leftCtr: null,
    rightCtr: 0.1,
  });
  expect(results.find(({ baselineRunId }) => baselineRunId === middle.id)?.result).toMatchObject({
    status: 'compared',
    preferredItemId: 12,
    leftCtr: 0.1,
    rightCtr: 0.1,
  });

  await db
    .delete(shopeeMetricSnapshots)
    .where(and(eq(shopeeMetricSnapshots.runId, middle.id), eq(shopeeMetricSnapshots.itemId, 11)));
  expect((await readCategoryExperiments(id)).map(({ result }) => result.status)).toEqual([
    'incomparable',
    'incomparable',
  ]);
});

test('SKU existente e acesso revogado impedem a escrita externa', async () => {
  const id = await account();
  const keys = await catalog(id);
  const batchId = await createPublicationBatch(id, keys, 'varied');
  const job = await claimAssistantJob();
  let writes = 0;
  const item = (
    await db
      .select()
      .from(assistantPublicationItems)
      .where(eq(assistantPublicationItems.id, job!.payload.itemId!))
  )[0]!;
  const existing = transport((url) => {
    if (url.pathname.endsWith('add_item')) {
      writes++;
      return envelope({ item_id: 1 });
    }
    if (url.pathname.endsWith('get_item_list'))
      return envelope({ item: [{ item_id: 123 }], has_next_page: false });
    return envelope({
      item_list: [{ item_id: 123, item_sku: item.sku, item_name: item.payload.item_name }],
    });
  });
  expect(await processAssistantJob(job!, existing)).toBe('blocked');
  expect(writes).toBe(0);
  await db.delete(studentProducts).where(eq(studentProducts.userId, id));
  const next = await claimAssistantJob();
  let calls = 0;
  expect(
    await processAssistantJob(
      next!,
      transport(() => {
        calls++;
        return envelope({});
      }),
    ),
  ).toBe('blocked');
  expect(calls).toBe(0);
  expect(
    (
      await db
        .select()
        .from(assistantPublicationBatches)
        .where(eq(assistantPublicationBatches.id, batchId))
    )[0]?.publishedAt,
  ).toBeNull();
  await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
});

test('IA reserva uma chamada por coleta, rejeita IDs inventados e limita três tentativas em 24h', async () => {
  const previousKey = env.OPENAI_API_KEY;
  env.OPENAI_API_KEY = 'integration-only';
  try {
    const id = await account('sll');
    const [connection] = await db
      .select()
      .from(shopeeConnections)
      .where(eq(shopeeConnections.userId, id));
    let calls = 0;
    const response = transport(() => {
      calls++;
      return Response.json({
        id: 'resp_integration',
        object: 'response',
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({ priorities: [{ action: 'review-offer', itemId: 999999 }] }),
                annotations: [],
              },
            ],
          },
        ],
      });
    });
    for (let index = 0; index < 4; index++) {
      const [run] = await db
        .insert(shopeeCollectionRuns)
        .values({
          userId: id,
          shopId: connection!.shopId,
          applicationId: 'live:123',
          authorizationId: connection!.authorizationId,
          status: 'completed',
          startedAt: new Date(Date.now() - 10000 + index * 1000),
        })
        .returning();
      await db.insert(shopeeMetricSnapshots).values({
        runId: run!.id,
        itemId: 1,
        title: 'Produto',
        categoryId: 10,
        views: 100 + index * 10,
        sales: 0,
      });
      const results = await Promise.all([
        generateAssistantAdvice(id, response),
        generateAssistantAdvice(id, response),
      ]);
      if (index < 3) {
        expect(results).toContain('unavailable');
        continue;
      }
      expect(results).toEqual(['limited', 'limited']);
    }
    expect(calls).toBe(3);
    const attempts = await db.select().from(assistantAdvice).where(eq(assistantAdvice.userId, id));
    expect(attempts).toHaveLength(3);
    expect(attempts.every((row) => row.status === 'failed')).toBe(true);
  } finally {
    env.OPENAI_API_KEY = previousKey;
  }
});

test('uma orientação válida fica salva e não faz nova chamada ao ser solicitada novamente', async () => {
  const previousKey = env.OPENAI_API_KEY;
  env.OPENAI_API_KEY = 'integration-only';
  try {
    const id = await account('sll');
    const [connection] = await db
      .select()
      .from(shopeeConnections)
      .where(eq(shopeeConnections.userId, id));
    const [run] = await db
      .insert(shopeeCollectionRuns)
      .values({
        userId: id,
        shopId: connection!.shopId,
        applicationId: 'live:123',
        authorizationId: connection!.authorizationId,
        status: 'completed',
      })
      .returning();
    await db.insert(shopeeMetricSnapshots).values({
      runId: run!.id,
      itemId: 1,
      title: 'Produto',
      categoryId: 10,
      views: 100,
      sales: 0,
    });
    let calls = 0;
    const fetcher = transport((_url, init) => {
      calls++;
      expect(JSON.parse(String(init.body))).toMatchObject({
        store: false,
        input: JSON.stringify({
          candidates: [{ action: 'collect-period', itemId: null }],
          data: [],
        }),
      });
      return Response.json({
        id: 'resp_test_valid',
        object: 'response',
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({ priorities: [{ action: 'collect-period', itemId: null }] }),
                annotations: [],
              },
            ],
          },
        ],
      });
    });
    expect(await generateAssistantAdvice(id, fetcher)).toBe('ready');
    expect(await generateAssistantAdvice(id, fetcher)).toBe('ready');
    expect(calls).toBe(1);
    const [advice] = await db.select().from(assistantAdvice).where(eq(assistantAdvice.userId, id));
    expect(advice?.priorities).toEqual([{ action: 'collect-period', itemId: null }]);
    expect((await readAssistantAdvice(id)).advice?.id).toBe(advice?.id);
    await db
      .update(assistantAdvice)
      .set({ priorities: [{ action: 'review-offer', itemId: 99999 }] })
      .where(eq(assistantAdvice.userId, id));
    expect((await readAssistantAdvice(id)).advice).toBeUndefined();
    expect(await generateAssistantAdvice(id, fetcher)).toBe('already-requested');
    expect(calls).toBe(1);
  } finally {
    env.OPENAI_API_KEY = previousKey;
  }
});

test.each(['reconnected', 'access revoked', 'new collection', 'incomplete', 'oversized'] as const)(
  'advice is discarded when its source or response is %s',
  async (scenario) => {
    const previousKey = env.OPENAI_API_KEY;
    env.OPENAI_API_KEY = 'integration-only';
    try {
      const id = await account('sll');
      const [connection] = await db
        .select()
        .from(shopeeConnections)
        .where(eq(shopeeConnections.userId, id));
      const source = {
        userId: id,
        shopId: connection!.shopId,
        applicationId: connection!.applicationId,
        authorizationId: connection!.authorizationId,
        status: 'completed' as const,
      };
      await db
        .insert(shopeeCollectionRuns)
        .values({ ...source, startedAt: new Date(Date.now() - 1000) });
      let canceled = false;
      const result = await generateAssistantAdvice(
        id,
        transport(async () => {
          if (scenario === 'reconnected') {
            await db
              .update(shopeeConnections)
              .set({ authorizationId: randomUUID() })
              .where(eq(shopeeConnections.userId, id));
          }

          if (scenario === 'access revoked') {
            await db.delete(manualProductGrants).where(eq(manualProductGrants.userId, id));
          }

          if (scenario === 'new collection') {
            await db.insert(shopeeCollectionRuns).values(source);
          }

          if (scenario === 'oversized') {
            return new Response(
              new ReadableStream({
                start(controller) {
                  controller.enqueue(new Uint8Array(128 * 1024 + 1));
                },
                cancel() {
                  canceled = true;
                },
              }),
              { headers: { 'content-type': 'application/json' } },
            );
          }

          return Response.json({
            id: 'resp_test',
            object: 'response',
            status: scenario === 'incomplete' ? 'incomplete' : 'completed',
            output: [
              {
                type: 'message',
                role: 'assistant',
                content: [
                  {
                    type: 'output_text',
                    text: JSON.stringify({
                      priorities: [{ action: 'collect-period', itemId: null }],
                    }),
                  },
                ],
              },
            ],
          });
        }),
      );
      expect(result).toBe('unavailable');
      const [saved] = await db.select().from(assistantAdvice).where(eq(assistantAdvice.userId, id));
      expect(saved).toMatchObject({ status: 'failed', priorities: [] });
      if (scenario === 'oversized') {
        expect(canceled).toBe(true);
      }
    } finally {
      env.OPENAI_API_KEY = previousKey;
    }
  },
);

test('preço alterado exige nova confirmação da dona e nunca reautoriza resultado incerto', async () => {
  const { publicationCorrections, reauthorizePublicationItem } =
    await import('@/features/assistant/server/corrections');
  const id = await account();
  const other = await account();
  const keys = await catalog(id);
  const batchId = await createPublicationBatch(id, keys, 'varied');
  const [item] = await db
    .select()
    .from(assistantPublicationItems)
    .where(eq(assistantPublicationItems.batchId, batchId));
  await db
    .update(assistantJobs)
    .set({ status: 'blocked' })
    .where(eq(assistantJobs.deduplicationKey, `publish:${item!.id}`));
  const [source] = await db
    .select()
    .from(supplierCatalog)
    .where(eq(supplierCatalog.sku, item!.sku));
  await db
    .update(supplierCatalog)
    .set({ product: { ...source!.product, priceCents: 2500 } })
    .where(eq(supplierCatalog.sku, item!.sku));
  await db
    .update(supplierPublicationMappings)
    .set({ payload: { ...item!.payload, original_price: 25 } })
    .where(eq(supplierPublicationMappings.sku, item!.sku));
  const [correction] = await publicationCorrections(id);
  expect(correction).toMatchObject({ previousPrice: 20, price: 25 });
  expect(await publicationCorrections(other)).toEqual([]);
  expect(await reauthorizePublicationItem(other, item!.id, correction!.fingerprint)).toBe(false);
  expect(await reauthorizePublicationItem(id, item!.id, '0'.repeat(64))).toBe(false);
  expect(await reauthorizePublicationItem(id, item!.id, correction!.fingerprint)).toBe(true);
  expect(await reauthorizePublicationItem(id, item!.id, correction!.fingerprint)).toBe(false);
  expect(
    (
      await db
        .select()
        .from(assistantPublicationItems)
        .where(eq(assistantPublicationItems.id, item!.id))
    )[0]?.payload.original_price,
  ).toBe(25);
  await db
    .update(assistantPublicationItems)
    .set({ status: 'unknown' })
    .where(eq(assistantPublicationItems.id, item!.id));
  await db
    .update(assistantJobs)
    .set({ status: 'blocked' })
    .where(eq(assistantJobs.deduplicationKey, `publish:${item!.id}`));
  expect(await reauthorizePublicationItem(id, item!.id, correction!.fingerprint)).toBe(false);
  await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
});

test('a seleção inicial exige a oferta exibida, mesmo se o fornecedor e o mapeamento já mudaram juntos', async () => {
  const id = await account();
  const keys = await catalog(id);
  const sku = keys[0]![1];
  const [source] = await db.select().from(supplierCatalog).where(eq(supplierCatalog.sku, sku));
  const [mapping] = await db
    .select()
    .from(supplierPublicationMappings)
    .where(eq(supplierPublicationMappings.sku, sku));
  await db
    .update(supplierCatalog)
    .set({ product: { ...source!.product, priceCents: 2500 } })
    .where(eq(supplierCatalog.sku, sku));
  await db
    .update(supplierPublicationMappings)
    .set({ payload: { ...mapping!.payload, original_price: 25 } })
    .where(eq(supplierPublicationMappings.sku, sku));
  expect(await rejectionMessage(createPublicationBatch(id, keys, 'varied'))).toContain(
    'offer-changed',
  );
  expect(
    await db
      .select()
      .from(assistantPublicationBatches)
      .where(eq(assistantPublicationBatches.userId, id)),
  ).toHaveLength(0);
  const refreshed = await availableSupplierProducts(id, 'user');
  const selections = refreshed.products.map(
    (product) => [product.supplierId, product.sku, product.fingerprint] as PublicationSelection,
  );
  const batchId = await createPublicationBatch(id, selections, 'varied');
  expect(
    (
      await db
        .select()
        .from(assistantPublicationItems)
        .where(
          and(
            eq(assistantPublicationItems.batchId, batchId),
            eq(assistantPublicationItems.sku, sku),
          ),
        )
    )[0]?.payload.original_price,
  ).toBe(25);
  await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
});

test('estoque alterado durante a busca de SKUs é conferido antes da escrita', async () => {
  const id = await account();
  const keys = await catalog(id);
  await createPublicationBatch(id, keys, 'varied');
  const job = await claimAssistantJob();
  const [item] = await db
    .select()
    .from(assistantPublicationItems)
    .where(eq(assistantPublicationItems.id, job!.payload.itemId!));
  let writes = 0;
  let changed = false;
  const fetcher = transport(async (url) => {
    if (url.pathname.endsWith('add_item')) {
      writes++;
      return envelope({ item_id: 123 });
    }
    if (!changed) {
      changed = true;
      const [source] = await db
        .select()
        .from(supplierCatalog)
        .where(eq(supplierCatalog.sku, item!.sku));
      await db
        .update(supplierCatalog)
        .set({ product: { ...source!.product, stock: 0 } })
        .where(eq(supplierCatalog.sku, item!.sku));
    }
    return emptyReads(url);
  });
  expect(await processAssistantJob(job!, fetcher)).toBe('blocked');
  expect(writes).toBe(0);
  expect(
    (
      await db
        .select()
        .from(assistantPublicationItems)
        .where(eq(assistantPublicationItems.id, item!.id))
    )[0]?.status,
  ).toBe('pending');
  await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
});

test.each(['reconnected', 'legacy'] as const)(
  'batch publications require a current confirmation for %s authorizations',
  async (scenario) => {
    const { publicationCorrections, reauthorizePublicationItem } =
      await import('@/features/assistant/server/corrections');
    const id = await account();
    const keys = await catalog(id);
    if (scenario === 'reconnected') {
      await db
        .update(shopeeConnections)
        .set({ authorizationId: randomUUID() })
        .where(eq(shopeeConnections.userId, id));
      expect(await rejectionMessage(createPublicationBatch(id, keys, 'varied'))).toContain(
        'offer-changed',
      );
    }

    const { products } = await availableSupplierProducts(id, null);
    expect(products).toHaveLength(5);
    await createPublicationBatch(
      id,
      products.map((product) => [product.supplierId, product.sku, product.fingerprint]),
      'varied',
    );
    await db
      .update(assistantJobs)
      .set({ runAt: new Date(Date.now() + DAY_MS) })
      .where(eq(assistantJobs.userId, id));
    const [item] = await db
      .select()
      .from(assistantPublicationItems)
      .where(eq(assistantPublicationItems.userId, id));
    const [job] = await db
      .update(assistantJobs)
      .set({ status: 'running', attempts: 1, leaseUntil: new Date(Date.now() + 300_000) })
      .where(eq(assistantJobs.deduplicationKey, `publish:${item!.id}`))
      .returning();
    if (scenario === 'legacy') {
      await db
        .update(assistantPublicationItems)
        .set({ authorizationId: null })
        .where(eq(assistantPublicationItems.id, item!.id));
    } else {
      await db
        .update(shopeeConnections)
        .set({ authorizationId: randomUUID() })
        .where(eq(shopeeConnections.userId, id));
    }

    let requests = 0;
    expect(
      await processAssistantJob(
        job!,
        transport(() => {
          requests++;
          return envelope({});
        }),
      ),
    ).toBe('blocked');
    expect(requests).toBe(0);
    const [correction] = await publicationCorrections(id);
    expect(correction?.itemId).toBe(item!.id);
    await db
      .update(shopeeConnections)
      .set({ authorizationId: randomUUID() })
      .where(eq(shopeeConnections.userId, id));
    expect(await reauthorizePublicationItem(id, item!.id, correction!.fingerprint)).toBe(false);
    const [fresh] = await publicationCorrections(id);
    expect(await reauthorizePublicationItem(id, item!.id, fresh!.fingerprint)).toBe(true);
    const retried = await claimAssistantJob();
    expect(retried?.id).toBe(job!.id);
    expect(
      await processAssistantJob(
        retried!,
        transport((url) =>
          url.pathname.endsWith('add_item') ? envelope({ item_id: 81001 }) : emptyReads(url),
        ),
      ),
    ).toBe('completed');
    await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
  },
);

test.each(['missing', 'unexpected', 'duplicate'] as const)(
  'SKU lookup rejects %s listing details',
  async (scenario) => {
    const access = { shopId: 1, accessToken: 'test-access' };
    const listing = { item_id: 17, item_sku: 'target', item_name: 'Expected' };
    const details =
      scenario === 'missing'
        ? []
        : scenario === 'unexpected'
          ? [listing, { ...listing, item_id: 18 }]
          : [listing, listing];
    await rejection(
      findListingsBySku(
        config,
        access,
        'target',
        transport((url) =>
          url.pathname.endsWith('get_item_list')
            ? envelope({ item: [{ item_id: 17 }], has_next_page: false })
            : envelope({ item_list: details }),
        ),
        ['NORMAL'],
      ),
    );
  },
);

test('SKU lookup fetches details once for overlapping catalog pages and statuses', async () => {
  const batches: string[] = [];
  const matches = await findListingsBySku(
    config,
    { shopId: 1, accessToken: 'test-access' },
    'target',
    transport((url) => {
      if (url.pathname.endsWith('get_item_list')) {
        const nextPage =
          url.searchParams.get('item_status') === 'NORMAL' &&
          url.searchParams.get('offset') === '0';
        return envelope({
          item: nextPage ? [{ item_id: 17 }, { item_id: 17 }] : [{ item_id: 17 }, { item_id: 18 }],
          has_next_page: nextPage,
          next_offset: nextPage ? 100 : 0,
        });
      }

      const id = url.searchParams.get('item_id_list')!;
      batches.push(id);
      return envelope({
        item_list: [{ item_id: Number(id), item_sku: id === '17' ? 'target' : '', item_name: id }],
      });
    }),
  );
  expect(matches.map((row) => row.item_id)).toEqual([17]);
  expect(batches).toEqual(['17', '18']);
});

test('worker antigo não envia depois que uma publicação ainda não iniciada é retomada', async () => {
  const id = await account();
  const keys = await catalog(id);
  await createPublicationBatch(id, keys, 'varied');
  const original = await claimAssistantJob();
  await db
    .update(assistantJobs)
    .set({ runAt: new Date(Date.now() + DAY_MS) })
    .where(eq(assistantJobs.userId, id));
  let replacement: Awaited<ReturnType<typeof claimAssistantJob>> = null;
  let writes = 0;
  let interrupted = false;
  const fetcher = transport(async (url) => {
    if (url.pathname.endsWith('add_item')) {
      writes++;
      return envelope({ item_id: 12345 });
    }
    if (!interrupted) {
      interrupted = true;
      await db
        .update(assistantJobs)
        .set({ leaseUntil: new Date(Date.now() - 1000) })
        .where(eq(assistantJobs.id, original!.id));
      replacement = await claimAssistantJob();
    }
    return emptyReads(url);
  });
  expect(await processAssistantJob(original!, fetcher)).toBe('stale');
  expect(writes).toBe(0);
  expect(replacement!.id).toBe(original!.id);
  expect(replacement!.attempts).toBe(original!.attempts + 1);
  expect(
    (await db.select().from(assistantJobs).where(eq(assistantJobs.id, original!.id)))[0]?.status,
  ).toBe('running');
  expect(await processAssistantJob(replacement!, fetcher)).toBe('completed');
  expect(writes).toBe(1);
  await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
});

test('a resposta aceita após a expiração é persistida sem deixar um job incerto órfão', async () => {
  const id = await account();
  const keys = await catalog(id);
  await createPublicationBatch(id, keys, 'varied');
  const job = await claimAssistantJob();
  await db
    .update(assistantJobs)
    .set({ runAt: new Date(Date.now() + DAY_MS) })
    .where(eq(assistantJobs.userId, id));
  const fetcher = transport(async (url) => {
    if (!url.pathname.endsWith('add_item')) return emptyReads(url);
    await db
      .update(assistantJobs)
      .set({ leaseUntil: new Date(Date.now() - 1000) })
      .where(eq(assistantJobs.id, job!.id));
    expect(await claimAssistantJob()).toBeNull();
    return envelope({ item_id: 56789 });
  });
  expect(await processAssistantJob(job!, fetcher)).toBe('completed');
  expect(
    (await db.select().from(assistantJobs).where(eq(assistantJobs.id, job!.id)))[0]?.status,
  ).toBe('completed');
  expect(
    (
      await db
        .select()
        .from(assistantPublicationItems)
        .where(eq(assistantPublicationItems.id, job!.payload.itemId!))
    )[0],
  ).toMatchObject({ status: 'published', itemId: 56789 });
  await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
});

test('an expired collection cannot publish metrics or overwrite a replacement attempt', async () => {
  const id = await account('sll');
  const [queued] = await db
    .insert(assistantJobs)
    .values({
      userId: id,
      kind: 'collect',
      deduplicationKey: `collect:lease-test:${id}`,
      runAt: new Date(0),
    })
    .returning({ id: assistantJobs.id });
  const original = await claimAssistantJob();
  expect(original?.id).toBe(queued?.id);
  if (!original) {
    throw new Error('The collection job was not claimed.');
  }

  let replacement: Awaited<ReturnType<typeof claimAssistantJob>> = null;
  const fetcher = transport(async (url) => {
    if (url.pathname.endsWith('get_item_list')) {
      return envelope({ item: [{ item_id: 17 }], has_next_page: false });
    }

    if (url.pathname.endsWith('get_item_base_info')) {
      await db
        .update(assistantJobs)
        .set({ leaseUntil: new Date(0) })
        .where(eq(assistantJobs.id, original.id));
      replacement = await claimAssistantJob();
      return envelope({ item_list: [{ item_id: 17, item_name: 'Fixture listing' }] });
    }

    if (url.pathname.endsWith('get_item_extra_info')) {
      return envelope({ item_list: [{ item_id: 17, views: 1 }] });
    }

    throw new Error('Unexpected marketplace request.');
  });
  expect(await processAssistantJob(original, fetcher)).toBe('stale');
  expect(replacement).toMatchObject({ id: original.id, attempts: original.attempts + 1 });
  expect(
    await db.query.assistantJobs.findFirst({ where: eq(assistantJobs.id, original.id) }),
  ).toMatchObject({ status: 'running', attempts: original.attempts + 1 });
  const [run] = await db
    .select()
    .from(shopeeCollectionRuns)
    .where(eq(shopeeCollectionRuns.userId, id));
  expect(run).toMatchObject({ status: 'failed', failure: 'lease-lost' });
  expect(
    await db.select().from(shopeeMetricSnapshots).where(eq(shopeeMetricSnapshots.runId, run!.id)),
  ).toEqual([]);

  if (!replacement) {
    throw new Error('The expired job was not reclaimed.');
  }

  expect(await processAssistantJob(replacement, transport(emptyReads))).toBe('completed');
  await db.delete(assistantJobs).where(eq(assistantJobs.userId, id));
});

test('uma falha temporária mantém a próxima coleta e o agendamento não contorna acesso removido', async () => {
  const id = await account('sll');
  await db.insert(assistantJobs).values({
    userId: id,
    kind: 'collect',
    deduplicationKey: randomUUID(),
    runAt: new Date(Date.now() - 1000),
  });
  const job = await claimAssistantJob();
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    expect(
      await processAssistantJob(
        job!,
        transport(() => new Response(null, { status: 429 })),
      ),
    ).toBe('blocked');
    expect(warn).toHaveBeenCalledWith('[assistant] Job ended with a failure.', {
      jobId: job!.id,
      jobKind: 'collect',
      attempt: 1,
      status: 'blocked',
      reason: 'unavailable',
      httpStatus: 429,
    });
  } finally {
    warn.mockRestore();
  }

  const [next] = await db
    .select()
    .from(assistantJobs)
    .where(and(eq(assistantJobs.userId, id), eq(assistantJobs.status, 'pending')));
  expect(next?.kind).toBe('collect');
  expect(next!.runAt.getTime()).toBeGreaterThan(Date.now() + 5 * 60 * 60 * 1000);
  await db.update(assistantJobs).set({ runAt: new Date() }).where(eq(assistantJobs.id, next!.id));
  const retry = await claimAssistantJob();
  expect(await processAssistantJob(retry!, transport(emptyReads))).toBe('completed');
  const [last] = await db
    .select()
    .from(assistantJobs)
    .where(and(eq(assistantJobs.userId, id), eq(assistantJobs.status, 'pending')));
  await db.delete(studentProducts).where(eq(studentProducts.userId, id));
  await db.update(assistantJobs).set({ runAt: new Date() }).where(eq(assistantJobs.id, last!.id));
  const revoked = await claimAssistantJob();
  let calls = 0;
  expect(
    await processAssistantJob(
      revoked!,
      transport(() => {
        calls++;
        return envelope({});
      }),
    ),
  ).toBe('blocked');
  expect(calls).toBe(0);
  expect(
    await db
      .select()
      .from(assistantJobs)
      .where(and(eq(assistantJobs.userId, id), eq(assistantJobs.status, 'pending'))),
  ).toHaveLength(0);
});

test('a collection database failure is recorded separately and keeps the next scheduled run', async () => {
  const userId = await account('sll');
  await db
    .insert(assistantJobs)
    .values({ userId, kind: 'collect', deduplicationKey: randomUUID() });
  const job = await claimAssistantJob();
  expect(job?.userId).toBe(userId);

  // PostgreSQL text rejects zero bytes, letting this fixture fail during snapshot persistence.
  const title = 'synthetic-listing-secret\0';
  const log = spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(
      await processAssistantJob(
        job!,
        transport((url) => {
          if (url.pathname.endsWith('get_item_list')) {
            return envelope({ item: [{ item_id: 1 }], has_next_page: false });
          }

          return envelope({
            item_list: url.pathname.endsWith('get_item_base_info')
              ? [{ item_id: 1, item_name: title }]
              : [],
          });
        }),
      ),
    ).toBe('blocked');
    expect(log.mock.calls).toEqual([
      [
        '[assistant] Job ended with an internal failure.',
        {
          jobId: job!.id,
          jobKind: 'collect',
          attempt: 1,
          status: 'blocked',
          reason: 'internal',
          source: 'database',
          sqlState: '22021',
        },
      ],
    ]);
  } finally {
    log.mockRestore();
  }

  const [run] = await db
    .select()
    .from(shopeeCollectionRuns)
    .where(eq(shopeeCollectionRuns.userId, userId));
  expect(run).toMatchObject({ status: 'failed', failure: 'internal' });
  const jobs = await db.select().from(assistantJobs).where(eq(assistantJobs.userId, userId));
  expect(jobs).toHaveLength(2);
  expect(jobs.find(({ id }) => id === job!.id)).toMatchObject({
    status: 'blocked',
    failure: 'internal',
  });
  expect(jobs.find(({ id }) => id !== job!.id)).toMatchObject({
    status: 'pending',
    recurringCollection: true,
  });
  await db.delete(assistantJobs).where(eq(assistantJobs.userId, userId));
});

test('a failed collection cleanup preserves the original provider error', async () => {
  const userId = await account('sll');
  const secret = 'synthetic-provider-secret';
  let cleanupBlocked = false;
  const log = spyOn(console, 'error').mockImplementation(() => {});
  try {
    const error = await rejection(
      collectStoreMetrics(
        userId,
        config,
        transport(async () => {
          // Leituras repetem 503: a trava que faz a limpeza falhar entra só na primeira chamada.
          if (cleanupBlocked) return new Response(secret, { status: 503 });
          cleanupBlocked = true;
          // Force the cleanup UPDATE to fail after the run has started.
          await db.execute(sql`
            alter table shopee_collection_runs
            add constraint test_collection_cleanup
            check (status <> 'failed') not valid
          `);
          return new Response(secret, { status: 503 });
        }),
      ),
    );
    expect(error).toBeInstanceOf(ShopeeApiError);
    expect(error).toMatchObject({ reason: 'unavailable', httpStatus: 503 });
    expect(log.mock.calls).toEqual([
      [
        '[assistant] Could not discard a failed collection.',
        {
          runId: expect.any(String),
          failure: 'unavailable',
          cleanup: { reason: 'internal', source: 'database', sqlState: '23514' },
        },
      ],
    ]);
  } finally {
    log.mockRestore();
    await db.execute(sql`
      alter table shopee_collection_runs drop constraint if exists test_collection_cleanup
    `);
  }
});

test('lote seguinte termina publicado sem aguardar uma análise que só existe para o lote inicial', async () => {
  const id = await account();
  const keys = await catalog(id, 6);
  const initialId = await createPublicationBatch(id, keys.slice(0, 5), 'varied');
  await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
  await db
    .update(assistantPublicationBatches)
    .set({ status: 'evaluated', publishedAt: new Date(Date.now() - 6 * DAY_MS) })
    .where(eq(assistantPublicationBatches.id, initialId));
  const expansionId = await createPublicationBatch(id, [keys[5]!], 'niche', 'expansion');
  const job = await claimAssistantJob();
  expect(
    await processAssistantJob(
      job!,
      transport((url) =>
        url.pathname.endsWith('add_item') ? envelope({ item_id: 998877 }) : emptyReads(url),
      ),
    ),
  ).toBe('completed');
  const [batch] = await db
    .select()
    .from(assistantPublicationBatches)
    .where(eq(assistantPublicationBatches.id, expansionId));
  expect(batch?.status).toBe('published');
  expect(batch?.publishedAt).toBeInstanceOf(Date);
  expect(
    await db
      .select()
      .from(assistantJobs)
      .where(and(eq(assistantJobs.userId, id), eq(assistantJobs.kind, 'evaluate'))),
  ).toHaveLength(0);
  await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
});

test('uma resposta perdida nas variações conserva o ID do pai e não cria outro anúncio', async () => {
  const id = await account();
  const keys = await catalog(id);
  const sku = keys[0]![1];
  const [source] = await db.select().from(supplierCatalog).where(eq(supplierCatalog.sku, sku));
  const product = {
    ...source!.product,
    variants: [
      { sku: `${sku}-p`, options: { Tamanho: 'P' }, costCents: 1000, priceCents: 2000, stock: 2 },
    ],
  };
  const mapped = { ...payload(sku), variations: buildProductVariations(product) };
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, id));
  await db.update(supplierCatalog).set({ product }).where(eq(supplierCatalog.sku, sku));
  await db
    .update(supplierPublicationMappings)
    .set({ payload: mapped })
    .where(
      and(eq(supplierPublicationMappings.userId, id), eq(supplierPublicationMappings.sku, sku)),
    );
  keys[0]![2] = publicationOfferFingerprint(mapped, {
    userId: id,
    shopId: connection!.shopId,
    applicationId: 'live:123',
    authorizationId: connection!.authorizationId,
  });
  await createPublicationBatch(id, keys, 'varied');
  await db
    .update(assistantJobs)
    .set({ runAt: new Date(Date.now() + DAY_MS) })
    .where(eq(assistantJobs.userId, id));
  const [item] = await db
    .select()
    .from(assistantPublicationItems)
    .where(and(eq(assistantPublicationItems.userId, id), eq(assistantPublicationItems.sku, sku)));
  const [job] = await db
    .update(assistantJobs)
    .set({ status: 'running', attempts: 1, leaseUntil: new Date(Date.now() + 300_000) })
    .where(eq(assistantJobs.deduplicationKey, `publish:${item!.id}`))
    .returning();
  let parents = 0;
  let modelWrites = 0;
  const fetcher = transport((url, init) => {
    if (url.pathname.endsWith('add_item')) {
      parents++;
      const sent = JSON.parse(String(init.body));
      expect(sent.variations).toBeUndefined();
      expect(sent.sourceImages).toBeUndefined();
      expect(sent.item_status).toBe('UNLIST');
      return envelope({ item_id: 99001 });
    }
    if (url.pathname.endsWith('get_model_list')) return envelope({ tier_variation: [], model: [] });
    if (url.pathname.endsWith('init_tier_variation')) {
      modelWrites++;
      throw new Error('Resposta perdida');
    }
    return emptyReads(url);
  });
  expect(await processAssistantJob(job!, fetcher)).toBe('unknown');
  const [uncertain] = await db
    .select()
    .from(assistantPublicationItems)
    .where(eq(assistantPublicationItems.id, item!.id));
  expect(uncertain?.itemId).toBe(99001);
  expect(uncertain?.status).toBe('unknown');
  await processAssistantJob(job!, fetcher);
  expect(parents).toBe(1);
  expect(modelWrites).toBe(1);
  let activationWrites = 0;
  let listingStatus = 'UNLIST';
  const resolved = transport((url) => {
    if (url.pathname.endsWith('get_item_list'))
      return envelope({
        item: url.searchParams.get('item_status') === listingStatus ? [{ item_id: 99001 }] : [],
        has_next_page: false,
      });
    if (url.pathname.endsWith('get_item_base_info'))
      return envelope({
        item_list: [
          {
            item_id: 99001,
            item_sku: sku,
            item_name: mapped.item_name,
            item_status: listingStatus,
          },
        ],
      });
    if (url.pathname.endsWith('get_model_list'))
      return envelope({
        tier_variation: mapped.variations!.tier_variation,
        model: [
          {
            model_sku: `${sku}-p`,
            tier_index: [0],
            price_info: [{ original_price: 20 }],
            stock_info_v2: { summary_info: { total_available_stock: 2 } },
          },
        ],
      });
    throw new Error('A conciliação não deve escrever');
  });
  const activate = transport((url, init) => {
    if (init.method === 'POST') {
      expect(url.pathname).toEndWith('update_item');
      activationWrites++;
      listingStatus = 'NORMAL';
      throw new Error('Activation response was lost');
    }

    return resolved(url, init);
  });
  await rejection(finishVariationPublication(id, item!.id, activate));
  expect(await finishVariationPublication(id, item!.id, activate)).toBe(false);
  expect(activationWrites).toBe(1);
  const [activation] = await db
    .select()
    .from(assistantPublicationItems)
    .where(eq(assistantPublicationItems.id, item!.id));
  expect(activation).toMatchObject({ status: 'unknown', failure: 'activation-uncertain' });
  expect((await reconcilePublicationItem(id, item!.id, resolved)).status).toBe('matched');
  expect(parents).toBe(1);
});

test.each(['initializing variations', 'activating the listing', 'revoked product access'])(
  'the worker rechecks live permission before the next publication write (%s)',
  async (stage) => {
    const id = await account();
    const keys = await catalog(id);
    const sku = keys[0]![1];
    const [source] = await db.select().from(supplierCatalog).where(eq(supplierCatalog.sku, sku));
    const product = {
      ...source!.product,
      variants: [
        { sku: `${sku}-p`, options: { Tamanho: 'P' }, costCents: 1000, priceCents: 2000, stock: 2 },
      ],
    };
    const mapped = { ...payload(sku), variations: buildProductVariations(product) };
    const [connection] = await db
      .select()
      .from(shopeeConnections)
      .where(eq(shopeeConnections.userId, id));
    await db.update(supplierCatalog).set({ product }).where(eq(supplierCatalog.sku, sku));
    await db
      .update(supplierPublicationMappings)
      .set({ payload: mapped })
      .where(
        and(eq(supplierPublicationMappings.userId, id), eq(supplierPublicationMappings.sku, sku)),
      );
    keys[0]![2] = publicationOfferFingerprint(mapped, {
      userId: id,
      shopId: connection!.shopId,
      applicationId: connection!.applicationId,
      authorizationId: connection!.authorizationId,
    });
    await createPublicationBatch(id, keys, 'varied');
    const [item] = await db
      .select()
      .from(assistantPublicationItems)
      .where(and(eq(assistantPublicationItems.userId, id), eq(assistantPublicationItems.sku, sku)));
    const [job] = await db
      .update(assistantJobs)
      .set({ status: 'running', attempts: 1, leaseUntil: new Date(Date.now() + 300_000) })
      .where(eq(assistantJobs.deduplicationKey, `publish:${item!.id}`))
      .returning();
    const writes: string[] = [];
    let modelReads = 0;
    const fetcher = transport(async (url, init) => {
      const path = url.pathname.split('/').at(-1)!;
      if (init.method === 'POST') writes.push(path);
      if (path === 'add_item') return envelope({ item_id: 99001 });
      if (path === 'init_tier_variation' || path === 'update_item') return envelope({});
      if (path === 'get_model_list') {
        modelReads++;
        if (modelReads === (stage === 'initializing variations' ? 1 : 2)) {
          if (stage === 'revoked product access') {
            await db
              .delete(manualProductGrants)
              .where(
                and(
                  eq(manualProductGrants.userId, id),
                  eq(manualProductGrants.product, 'loja-pronta'),
                ),
              );
          } else {
            await removeShopeeConnection(id, config);
          }
        }

        return envelope(
          modelReads === 1
            ? { tier_variation: [], model: [] }
            : {
                tier_variation: mapped.variations!.tier_variation,
                model: [
                  {
                    model_sku: `${sku}-p`,
                    tier_index: [0],
                    price_info: [{ original_price: 20 }],
                    stock_info_v2: { summary_info: { total_available_stock: 2 } },
                  },
                ],
              },
        );
      }
      return emptyReads(url);
    });
    expect(await processAssistantJob(job!, fetcher)).toBe('unknown');
    expect(writes).toEqual(
      stage === 'initializing variations' ? ['add_item'] : ['add_item', 'init_tier_variation'],
    );
    const [saved] = await db
      .select()
      .from(assistantPublicationItems)
      .where(eq(assistantPublicationItems.id, item!.id));
    expect(saved).toMatchObject({ status: 'unknown', itemId: 99001 });
  },
);

test.each(['UNLIST', 'BANNED', 'NORMAL', 'different item'])(
  'simple listing reconciliation requires a live item before advancing the batch (%s)',
  async (status) => {
    const id = await account();
    const batchId = await createPublicationBatch(id, await catalog(id), 'varied');
    const items = await db
      .select()
      .from(assistantPublicationItems)
      .where(eq(assistantPublicationItems.batchId, batchId));
    const target = items[0]!;
    for (const [index, item] of items.entries()) {
      await db
        .update(assistantPublicationItems)
        .set(
          item.id === target.id
            ? { status: 'unknown', ...(status === 'different item' ? { itemId: 9998 } : {}) }
            : { status: 'published', itemId: 70000 + index, publishedAt: new Date() },
        )
        .where(eq(assistantPublicationItems.id, item.id));
    }
    await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
    await db
      .update(assistantJobs)
      .set({ status: 'unknown' })
      .where(eq(assistantJobs.deduplicationKey, `publish:${target.id}`));
    const remoteStatus = status === 'different item' ? 'NORMAL' : status;
    const fetcher = transport((url, init) => {
      expect(init.method).not.toBe('POST');
      if (url.pathname.endsWith('get_item_list'))
        return envelope({
          item: url.searchParams.get('item_status') === remoteStatus ? [{ item_id: 9999 }] : [],
          has_next_page: false,
        });
      if (url.pathname.endsWith('get_item_base_info'))
        return envelope({
          item_list: [
            {
              item_id: 9999,
              item_sku: target.sku,
              item_name: target.payload.item_name,
              item_status: remoteStatus,
            },
          ],
        });
      throw new Error('Unexpected reconciliation endpoint');
    });
    const live = status === 'NORMAL';
    expect((await reconcilePublicationItem(id, target.id, fetcher)).status).toBe(
      live ? 'matched' : 'ambiguous',
    );
    const [savedItem] = await db
      .select()
      .from(assistantPublicationItems)
      .where(eq(assistantPublicationItems.id, target.id));
    const [batch] = await db
      .select()
      .from(assistantPublicationBatches)
      .where(eq(assistantPublicationBatches.id, batchId));
    const [store] = await db.select().from(stores).where(eq(stores.userId, id));
    const evaluationJobs = await db
      .select()
      .from(assistantJobs)
      .where(and(eq(assistantJobs.userId, id), eq(assistantJobs.kind, 'evaluate')));
    expect(savedItem?.status).toBe(live ? 'published' : 'unknown');
    expect(store?.phase).toBe(live ? 6 : 5);
    expect(batch?.status).toBe(live ? 'observing' : 'publishing');
    expect(Boolean(batch?.publishedAt)).toBe(live);
    expect(evaluationJobs).toHaveLength(live ? 1 : 0);
    await db.update(assistantJobs).set({ status: 'completed' }).where(eq(assistantJobs.userId, id));
  },
);
