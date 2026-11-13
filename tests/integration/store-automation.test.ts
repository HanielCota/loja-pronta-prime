import sharp from 'sharp';
import { brandFingerprint } from '@/features/brand/server/fingerprint';
import { queueAutomaticBrands, queueApprovedBrand } from '@/features/brand/server/publication';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  user,
  session,
  studentProducts,
  studentExperiences,
  manualProductGrants,
  shopeeConnections,
  storeAutomationJobs,
  storeBrand,
  runtimeHeartbeats,
  supplierFeedSubscriptions,
  supplierFeedWatermarks,
  supplierCatalog,
  supplierPublicationMappings,
  shopeeCollectionRuns,
  shopeeMetricSnapshots,
  assistantCategoryExperiments,
  assistantPlaybooks,
} from '@/server/db/schema';
import { shopeeConfigurationSchema, shopeeTokenOwner } from '@/features/shopee/authorization';
import type { SupplierProduct } from '@/features/shopee/catalog';
import { removeShopeeConnection } from '@/features/shopee/server/connection';
import { encryptShopeeToken } from '@/lib/shopee-protocol';
import {
  queueStoreChange,
  queueListingChanges,
  processStoreChange,
  reconcileStoreChange,
  retryStoreBrand,
  retryStoreListing,
  finishClonedVariations,
} from '@/features/assistant/server/store-changes';
import { hasHealthyAssistantWorker } from '@/server/runtime-health';
import { syncSupplierFeeds } from '@/features/assistant/server/supplier-sync';
import { publicationPayloadSchema, type PublicationPayload } from '@/features/assistant/model';
import { readCloneOffer, newCloneTemplate } from '@/features/assistant/server/listing-clones';
import { startReadyCloneExperiments } from '@/features/assistant/server/clone-observation';
import { ensureInitialAssistantPlaybooks } from '@/features/assistant/server/initial-playbooks';
import { readCategoryExperiments } from '@/features/assistant/server/experiments';
import { rejection, rejectionMessage } from '../support/rejection';

const settings = {
  SHOPEE_PARTNER_ID: '123',
  SHOPEE_PARTNER_KEY: 'integration-only',
  SHOPEE_TOKEN_ENCRYPTION_KEY: 'cd'.repeat(32),
  SHOPEE_ENABLED: 'true',
  SHOPEE_PUBLICATION_ENABLED: 'true',
  SHOPEE_BRAND_PUBLICATION_ENABLED: 'true',
  SHOPEE_ENVIRONMENT: 'live',
  SHOPEE_PILOT_USER_IDS: '',
};
const previous = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
const ids: string[] = [];
const config = shopeeConfigurationSchema.parse(settings);
let shopId = 9900000;
beforeAll(() => Object.assign(process.env, settings));
afterAll(async () => {
  for (const id of ids) await db.delete(user).where(eq(user.id, id));
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) {
      delete process.env[key];
      continue;
    }
    process.env[key] = value;
  }
  await db.$client.end();
});
async function account() {
  const id = randomUUID();
  ids.push(id);
  const shop = ++shopId;
  await db
    .insert(user)
    .values({ id, email: `${id}@example.invalid`, name: 'Teste', mustChangePassword: false });
  await db.insert(studentProducts).values([
    { userId: id, product: 'sll' },
    { userId: id, product: 'loja-pronta' },
  ]);
  await db.insert(manualProductGrants).values([
    { userId: id, product: 'sll' },
    { userId: id, product: 'loja-pronta' },
  ]);
  const owner = shopeeTokenOwner(id, shop, config);
  await db.insert(shopeeConnections).values({
    userId: id,
    shopId: shop,
    applicationId: 'live:123',
    accessTokenEncrypted: encryptShopeeToken(
      'test-access',
      config.SHOPEE_TOKEN_ENCRYPTION_KEY,
      owner,
    ),
    refreshTokenEncrypted: encryptShopeeToken(
      'test-refresh',
      config.SHOPEE_TOKEN_ENCRYPTION_KEY,
      owner,
    ),
    accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
  });
  return id;
}
const transport = (handler: (url: URL, init: RequestInit) => Response | Promise<Response>) =>
  ((input: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(handler(new URL(String(input)), init ?? {}))) as typeof fetch;
const envelope = (response: unknown) => Response.json({ error: '', response });

async function studentSession(userId: string) {
  const id = randomUUID();
  await db.insert(session).values({
    id,
    userId,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + 60_000),
  });
  return id;
}

test('a listing batch validates all changes and concurrent submissions reuse the same jobs', async () => {
  const userId = await account();
  const actor = { userId, sessionId: await studentSession(userId) };
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, userId));
  const destination = {
    applicationId: connection!.applicationId,
    shopId: connection!.shopId,
    authorizationId: connection!.authorizationId,
  };
  const first = { item_id: 42, item_name: 'First' };
  const second = { item_id: 43, item_name: 'Second' };
  const loadJobs = () =>
    db
      .select()
      .from(storeAutomationJobs)
      .where(eq(storeAutomationJobs.userId, userId))
      .orderBy(storeAutomationJobs.createdAt, storeAutomationJobs.id);
  await rejection(queueListingChanges(actor, 'edit', [first, { item_id: 43 }], destination));
  await rejection(queueListingChanges(actor, 'edit', [first, first], destination));
  expect(await loadJobs()).toEqual([]);

  try {
    const results = await Promise.all([
      queueListingChanges(actor, 'edit', [first, second], destination),
      queueListingChanges(actor, 'edit', [first, second], destination),
    ]);
    expect(results[0]).toEqual(results[1]);
    const queued = await loadJobs();
    expect(queued.map((job) => job.id)).toEqual(results[0]);
    expect(queued.map((job) => job.payload)).toEqual([first, second]);
  } finally {
    await db.delete(storeAutomationJobs).where(eq(storeAutomationJobs.userId, userId));
  }
});

test('requeuing a blocked listing requires a live session and the original authorization', async () => {
  const id = await account();
  const sessionId = await studentSession(id);
  const jobId = await queueStoreChange(id, 'edit', { item_id: 42, item_name: 'New title' });
  await db
    .update(storeAutomationJobs)
    .set({ status: 'blocked' })
    .where(eq(storeAutomationJobs.id, jobId));
  await db.update(session).set({ impersonatedBy: id }).where(eq(session.id, sessionId));
  expect(await retryStoreListing(id, jobId, sessionId)).toBe(false);
  await db.update(session).set({ impersonatedBy: null }).where(eq(session.id, sessionId));
  await db
    .update(shopeeConnections)
    .set({ authorizationId: randomUUID() })
    .where(eq(shopeeConnections.userId, id));
  expect(await retryStoreListing(id, jobId, sessionId)).toBe(false);
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(job?.status).toBe('blocked');
  await db
    .update(shopeeConnections)
    .set({ authorizationId: job!.authorizationId! })
    .where(eq(shopeeConnections.userId, id));
  expect(await retryStoreListing(id, jobId, sessionId)).toBe(true);
  const [retried] = await db
    .delete(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId))
    .returning({ status: storeAutomationJobs.status });
  expect(retried?.status).toBe('pending');
});

test('a prepared listing cannot enter the queue after its initiating session ends', async () => {
  const id = await account();
  const sessionId = await studentSession(id);
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, id));
  const destination = {
    applicationId: connection!.applicationId,
    shopId: connection!.shopId,
    authorizationId: connection!.authorizationId,
  };
  await db.delete(session).where(eq(session.id, sessionId));
  await rejection(
    queueStoreChange(
      id,
      'edit',
      { item_id: 42, item_name: 'New title' },
      undefined,
      destination,
      sessionId,
    ),
  );
  expect(
    await db.select().from(storeAutomationJobs).where(eq(storeAutomationJobs.userId, id)),
  ).toEqual([]);
});

test.each(['session revoked', 'reconnected', 'entitlement revoked'] as const)(
  'listing reconciliation rechecks the actor and the connection after Shopee reads (%s)',
  async (scenario) => {
    const id = await account();
    const sessionId = await studentSession(id);
    const jobId = await queueStoreChange(id, 'edit', { item_id: 42, item_name: 'New title' });
    await db
      .update(storeAutomationJobs)
      .set({ status: 'unknown' })
      .where(eq(storeAutomationJobs.id, jobId));
    let reads = 0;
    const fetcher = transport(async () => {
      reads++;
      if (scenario === 'session revoked') {
        await db.delete(session).where(eq(session.id, sessionId));
      } else if (scenario === 'reconnected') {
        await db
          .update(shopeeConnections)
          .set({ authorizationId: randomUUID() })
          .where(eq(shopeeConnections.userId, id));
      } else {
        await db
          .delete(manualProductGrants)
          .where(and(eq(manualProductGrants.userId, id), eq(manualProductGrants.product, 'sll')));
      }

      return envelope({ item_list: [{ item_id: 42, item_name: 'New title' }] });
    });
    expect(await reconcileStoreChange(id, jobId, fetcher, sessionId, 'brand')).toBe(false);
    expect(reads).toBe(0);
    expect(await reconcileStoreChange(id, jobId, fetcher, sessionId, 'listing')).toBe(false);
    expect(reads).toBe(1);
    const [job] = await db
      .select()
      .from(storeAutomationJobs)
      .where(eq(storeAutomationJobs.id, jobId));
    expect(job?.status).toBe('unknown');
  },
);

test('timeout de perfil não é reenviado e a conciliação consulta o valor efetivo', async () => {
  const id = await account();
  const payload = {
    shop_name: 'Minha loja',
    description: 'Descrição da loja',
    shop_logo: 'https://images.example.com/logo.jpg',
  };
  const jobId = await queueStoreChange(id, 'brand', payload);
  expect(await queueStoreChange(id, 'brand', payload)).toBe(jobId);
  let writes = 0;
  await processStoreChange(
    transport((url) => {
      if (url.pathname.endsWith('get_profile')) return envelope({ shop_name: 'Antigo' });
      writes++;
      throw new Error('Resposta perdida');
    }),
  );
  const [unknown] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(unknown?.status).toBe('unknown');
  expect(writes).toBe(1);
  expect(
    await processStoreChange(
      transport(() => {
        throw new Error('Não deve chamar');
      }),
    ),
  ).toBe(false);
  expect(
    await reconcileStoreChange(
      id,
      jobId,
      transport(() => envelope({ shop_name: 'Outro' })),
    ),
  ).toBe(false);
  expect(
    await reconcileStoreChange(
      id,
      jobId,
      transport(() => envelope(payload)),
    ),
  ).toBe(true);
  expect(writes).toBe(1);
});
test('revogação depois da confirmação impede qualquer escrita', async () => {
  const id = await account();
  const jobId = await queueStoreChange(id, 'edit', { item_id: 55, item_name: 'Novo título' });
  await db
    .delete(studentProducts)
    .where(and(eq(studentProducts.userId, id), eq(studentProducts.product, 'sll')));
  let requests = 0;
  await processStoreChange(
    transport(() => {
      requests++;
      return envelope({});
    }),
  );
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(job?.status).toBe('blocked');
  expect(requests).toBe(0);
});
test('categoria incompatível bloqueia a tarefa e conserva a configuração anterior', async () => {
  const id = await account();
  const jobId = await queueStoreChange(id, 'edit', {
    item_id: 56,
    category_id: 200,
    attribute_list: [],
  });
  let writes = 0;
  await processStoreChange(
    transport((url, init) => {
      if (init.method === 'POST') writes++;
      if (url.pathname.endsWith('get_item_base_info'))
        return envelope({ item_list: [{ item_id: 56, category_id: 100 }] });
      if (url.pathname.endsWith('get_category'))
        return envelope({ category_list: [{ category_id: 200, has_children: false }] });
      return envelope({ attribute_list: [{ attribute_id: 1, is_mandatory: true }] });
    }),
  );
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(job?.status).toBe('blocked');
  expect(writes).toBe(0);
});
test('duas execuções simultâneas não consomem a mesma alteração', async () => {
  const id = await account();
  const jobId = await queueStoreChange(id, 'edit', { item_id: 57, item_name: 'Novo título' });
  let writes = 0;
  const fetcher = transport((_url, init) => {
    if (init.method === 'POST') {
      writes++;
      return envelope({});
    }
    return envelope({
      item_list: [{ item_id: 57, item_name: writes === 0 ? 'Antigo' : 'Novo título' }],
    });
  });
  await Promise.all([processStoreChange(fetcher), processStoreChange(fetcher)]);
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(job?.status).toBe('completed');
  expect(writes).toBe(1);
  expect(job?.baseline?.item_name).toBe('Antigo');
});
test('uma escrita interrompida permanece incerta após reinício', async () => {
  const id = await account();
  const jobId = await queueStoreChange(id, 'edit', { item_id: 58, item_name: 'Novo' });
  await db
    .update(storeAutomationJobs)
    .set({ status: 'running', leaseUntil: new Date(Date.now() - 1_000) })
    .where(eq(storeAutomationJobs.id, jobId));
  let requests = 0;
  await processStoreChange(
    transport(() => {
      requests++;
      return envelope({});
    }),
  );
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(job?.status).toBe('unknown');
  expect(requests).toBe(0);
});

test.each([
  { lease: null, failure: null, status: 'blocked', reason: 'interrupted-before-send' },
  { lease: new Date(0), failure: null, status: 'blocked', reason: 'interrupted-before-send' },
  { lease: null, failure: 'dispatch-uncertain', status: 'unknown', reason: 'interrupted' },
  {
    lease: new Date(0),
    failure: 'activation-uncertain',
    status: 'unknown',
    reason: 'activation-uncertain',
  },
])('store recovery classifies interrupted attempts from durable state ($reason)', async (state) => {
  const id = await account();
  const jobId = await queueStoreChange(id, 'edit', { item_id: 58, item_name: 'After' });
  await db
    .update(storeAutomationJobs)
    .set({
      status: 'running',
      leaseId: randomUUID(),
      leaseUntil: state.lease,
      failure: state.failure,
    })
    .where(eq(storeAutomationJobs.id, jobId));

  let requests = 0;
  expect(
    await processStoreChange(
      transport(() => {
        requests++;
        throw new Error('Interrupted jobs must not contact Shopee.');
      }),
    ),
  ).toBe(false);
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(job).toMatchObject({
    status: state.status,
    failure: state.reason,
    leaseId: null,
    leaseUntil: null,
  });
  expect(requests).toBe(0);
});

test('store recovery skips a locked expired job and runs an independent edit', async () => {
  const id = await account();
  const first = await queueStoreChange(id, 'edit', { item_id: 58, item_name: 'First' });
  const other = await account();
  const next = await queueStoreChange(other, 'edit', { item_id: 59, item_name: 'Next' });
  await db
    .update(storeAutomationJobs)
    .set({ status: 'running', leaseId: randomUUID(), leaseUntil: new Date(0) })
    .where(eq(storeAutomationJobs.id, first));
  const blocker = await db.$client.connect();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let work: Promise<boolean> | undefined;
  try {
    await blocker.query('begin');
    await blocker.query('select id from store_automation_jobs where id=$1 for update', [first]);
    const fetcher = transport((_url, init) =>
      init.method === 'POST'
        ? envelope({})
        : envelope({ item_list: [{ item_id: 59, item_name: 'Next' }] }),
    );
    work = processStoreChange(fetcher);
    const deadline = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Recovery waited for a locked job.')), 3000);
    });
    expect(await Promise.race([work, deadline])).toBe(true);
    const [job] = await db
      .select()
      .from(storeAutomationJobs)
      .where(eq(storeAutomationJobs.id, next));
    expect(job?.status).toBe('completed');
  } finally {
    clearTimeout(timeout);
    try {
      await blocker.query('rollback');
    } finally {
      blocker.release();
      await work;
    }
  }
});

test.each(['late confirmation', 'late rejection'] as const)(
  'an expired store worker cannot overwrite recovery after dispatch (%s)',
  async (outcome) => {
    const id = await account();
    const jobId = await queueStoreChange(id, 'edit', { item_id: 58, item_name: 'After' });
    let writes = 0;
    const fetcher = transport(async (_url, init) => {
      if (init.method === 'POST') {
        writes++;
        const [reserved] = await db
          .select()
          .from(storeAutomationJobs)
          .where(eq(storeAutomationJobs.id, jobId));
        expect(reserved).toMatchObject({ status: 'running', failure: 'dispatch-uncertain' });
        expect(reserved?.leaseId).toBeString();
        await db
          .update(storeAutomationJobs)
          .set({ leaseUntil: new Date(0) })
          .where(eq(storeAutomationJobs.id, jobId));
        expect(await processStoreChange(fetcher)).toBe(false);
        if (outcome === 'late rejection') {
          return Response.json({ error: 'permission_denied' });
        }

        return envelope({});
      }

      return envelope({ item_list: [{ item_id: 58, item_name: writes ? 'After' : 'Before' }] });
    });
    expect(await processStoreChange(fetcher)).toBe(true);
    const [job] = await db
      .select()
      .from(storeAutomationJobs)
      .where(eq(storeAutomationJobs.id, jobId));
    expect(job).toMatchObject({
      status: 'unknown',
      failure: 'interrupted',
      leaseId: null,
      leaseUntil: null,
    });
    expect(writes).toBe(1);
  },
);

test('a previous worker cannot dispatch under a replacement attempt of the same job', async () => {
  const id = await account();
  const jobId = await queueStoreChange(id, 'edit', { item_id: 58, item_name: 'After' });
  const replacement = randomUUID();
  let writes = 0;
  await processStoreChange(
    transport(async (_url, init) => {
      if (init.method === 'POST') {
        writes++;
        return envelope({});
      }

      await db
        .update(storeAutomationJobs)
        .set({ leaseId: replacement, leaseUntil: new Date(Date.now() + 60_000) })
        .where(eq(storeAutomationJobs.id, jobId));
      return envelope({ item_list: [{ item_id: 58, item_name: 'Before' }] });
    }),
  );
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(job).toMatchObject({ status: 'running', leaseId: replacement, baseline: null });
  expect(writes).toBe(0);
});

test('a listing edit requires a single exact read-back before completion', async () => {
  const id = await account();
  const jobId = await queueStoreChange(id, 'edit', { item_id: 58, item_name: 'After' });
  const before = { item_id: 58, item_name: 'Before' };
  const after = { item_id: 58, item_name: 'After' };
  let writes = 0;
  await processStoreChange(
    transport((_url, init) => {
      if (init.method === 'POST') {
        writes++;
        return envelope({});
      }

      return envelope({ item_list: writes === 0 ? [before] : [after, before] });
    }),
  );
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(job?.status).toBe('unknown');
  expect(writes).toBe(1);
  expect(
    await reconcileStoreChange(
      id,
      jobId,
      transport(() => envelope({ item_list: [before] })),
    ),
  ).toBe(false);
  expect(
    await reconcileStoreChange(
      id,
      jobId,
      transport(() => envelope({ item_list: [after] })),
    ),
  ).toBe(true);
});

test('listing edit confirmation tolerates the key order of stored attributes', async () => {
  const id = await account();
  const jobId = await queueStoreChange(id, 'edit', {
    item_id: 58,
    category_id: 20,
    attribute_list: [
      {
        attribute_id: 1,
        attribute_value_list: [{ value_id: 2, original_value_name: 'Cotton' }],
      },
    ],
  });
  let writes = 0;
  await processStoreChange(
    transport((url, init) => {
      if (init.method === 'POST') {
        writes++;
        return envelope({});
      }

      if (url.pathname.endsWith('/get_category')) {
        return envelope({ category_list: [{ category_id: 20, has_children: false }] });
      }

      if (url.pathname.endsWith('/get_attributes')) {
        return envelope({ attribute_list: [{ attribute_id: 1, is_mandatory: true }] });
      }

      return envelope({
        item_list: [
          writes === 0
            ? { item_id: 58, category_id: 10 }
            : {
                item_id: 58,
                category_id: 20,
                attribute_list: [
                  {
                    attribute_value_list: [{ original_value_name: 'Cotton', value_id: 2 }],
                    attribute_id: 1,
                  },
                ],
              },
        ],
      });
    }),
  );
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(job?.status).toBe('completed');
  expect(writes).toBe(1);
});

test('workers process listing edits for one destination in order while other stores can run', async () => {
  const firstStore = await account();
  const otherStore = await account();
  const first = await queueStoreChange(firstStore, 'edit', { item_id: 71, item_name: 'First' });
  const next = await queueStoreChange(firstStore, 'edit', { item_id: 71, item_name: 'Next' });
  const independent = await queueStoreChange(otherStore, 'edit', {
    item_id: 72,
    item_name: 'Independent',
  });
  const at = Date.now() - 10_000;
  await db
    .update(storeAutomationJobs)
    .set({ createdAt: new Date(at) })
    .where(eq(storeAutomationJobs.id, first));
  await db
    .update(storeAutomationJobs)
    .set({ createdAt: new Date(at + 1) })
    .where(eq(storeAutomationJobs.id, next));
  await db
    .update(storeAutomationJobs)
    .set({ createdAt: new Date(at + 2) })
    .where(eq(storeAutomationJobs.id, independent));
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const writes: string[] = [];
  const remoteNames = new Map<number, string>();
  const fetcher = transport(async (url, init) => {
    if (init.method === 'POST') {
      const { item_id, item_name } = JSON.parse(String(init.body));
      writes.push(item_name);
      remoteNames.set(item_id, item_name);
      return envelope({});
    }

    const itemId = Number(url.searchParams.get('item_id_list'));
    if (itemId === 71 && writes.length === 0) {
      started.resolve();
      await release.promise;
    }

    return envelope({
      item_list: [{ item_id: itemId, item_name: remoteNames.get(itemId) ?? 'Before' }],
    });
  });
  const firstWorker = processStoreChange(fetcher);
  try {
    await Promise.race([started.promise, firstWorker]);
    expect(await processStoreChange(fetcher)).toBe(true);
    expect(writes).toEqual(['Independent']);
    expect(await processStoreChange(fetcher)).toBe(false);
  } finally {
    release.resolve();
    await firstWorker;
  }

  expect(await processStoreChange(fetcher)).toBe(true);
  expect(writes).toEqual(['Independent', 'First', 'Next']);
});

test('a saúde distingue uma rotina ativa de um registro antigo', async () => {
  const id = randomUUID();
  await db
    .insert(runtimeHeartbeats)
    .values({ id, service: 'assistant', seenAt: new Date(Date.now() - 100_000) });
  expect(await hasHealthyAssistantWorker()).toBe(false);
  await db
    .update(runtimeHeartbeats)
    .set({ seenAt: new Date() })
    .where(eq(runtimeHeartbeats.id, id));
  expect(await hasHealthyAssistantWorker()).toBe(true);
  await db
    .delete(runtimeHeartbeats)
    .where(and(eq(runtimeHeartbeats.id, id), eq(runtimeHeartbeats.service, 'assistant')));
});

test('a inicialização disponibiliza os três roteiros uma vez e preserva a edição publicada', async () => {
  const before = new Set(
    (await db.select({ id: assistantPlaybooks.id }).from(assistantPlaybooks)).map((row) => row.id),
  );
  let created: string[] = [];
  try {
    await ensureInitialAssistantPlaybooks();
    const first = await db.select().from(assistantPlaybooks);
    created = first.filter((row) => !before.has(row.id)).map((row) => row.id);
    expect(
      new Set(first.filter((row) => row.publishedAt && !row.archivedAt).map((row) => row.strategy))
        .size,
    ).toBe(3);
    const selected = first.find((row) => created.includes(row.id));
    if (selected) {
      const actions = selected.actions.map((action, index) =>
        index === 0 ? { ...action, description: 'Texto revisado pela administração.' } : action,
      );
      await db
        .update(assistantPlaybooks)
        .set({ actions })
        .where(eq(assistantPlaybooks.id, selected.id));
      await ensureInitialAssistantPlaybooks();
      const [unchanged] = await db
        .select()
        .from(assistantPlaybooks)
        .where(eq(assistantPlaybooks.id, selected.id));
      expect(unchanged?.actions[0]?.description).toBe('Texto revisado pela administração.');
    }
    expect(
      (await db.select({ id: assistantPlaybooks.id }).from(assistantPlaybooks))
        .map((row) => row.id)
        .toSorted(),
    ).toEqual(first.map((row) => row.id).toSorted());
  } finally {
    if (created.length)
      await db.delete(assistantPlaybooks).where(inArray(assistantPlaybooks.id, created));
  }
});

test('CTR de relatório conserva origem e período, sem subtrair contadores de outro intervalo', async () => {
  const id = await account();
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, id));
  const baselineId = randomUUID(),
    latestId = randomUUID();
  const start = new Date(Date.now() - 86_400_000),
    end = new Date(Date.now() - 1000);
  await db.insert(shopeeCollectionRuns).values([
    {
      id: baselineId,
      userId: id,
      shopId: connection!.shopId,
      applicationId: 'live:123',
      status: 'completed',
      startedAt: start,
    },
    {
      id: latestId,
      userId: id,
      shopId: connection!.shopId,
      applicationId: 'live:123',
      status: 'completed',
      startedAt: end,
      trafficReport: {
        shopId: connection!.shopId,
        applicationId: 'live:123',
        source: 'Relatório autorizado',
        start: start.toISOString(),
        end: end.toISOString(),
        items: [
          { itemId: 11, categoryId: 10, views: 200, impressions: 10000, clicks: 100, sales: 2 },
          { itemId: 12, categoryId: 20, views: 300, impressions: 20000, clicks: 400, sales: 3 },
        ],
      },
    },
  ]);
  await db.insert(assistantCategoryExperiments).values({
    userId: id,
    shopId: connection!.shopId,
    applicationId: 'live:123',
    leftItemId: 11,
    rightItemId: 12,
    baselineRunId: baselineId,
    minViews: 100,
  });
  const [experiment] = await readCategoryExperiments(id);
  expect(experiment?.result.source).toBe('Relatório autorizado');
  expect(experiment?.result.leftCtr).toBe(0.01);
  expect(experiment?.result.rightCtr).toBe(0.02);
  expect(experiment?.result.start).toBe(start.toISOString());
  await db
    .update(shopeeCollectionRuns)
    .set({
      trafficReport: sql`jsonb_set(${shopeeCollectionRuns.trafficReport}, '{end}', to_jsonb(${new Date(end.getTime() + 1).toISOString()}::text))`,
    })
    .where(eq(shopeeCollectionRuns.id, latestId));
  const [outsideWindow] = await readCategoryExperiments(id);
  expect(outsideWindow?.result.source).toBeUndefined();
});

test('feed antigo não recupera preço anterior e catálogo completo remove estoque de item ausente', async () => {
  const id = await account();
  const supplierId = `feed-${randomUUID()}`;
  const previousFeeds = process.env.SUPPLIER_FEEDS;
  const previousAssistedSupplier = process.env.SHOPEE_ASSISTED_SUPPLIER_ID;
  process.env.SUPPLIER_FEEDS = JSON.stringify([
    {
      id: supplierId,
      name: 'Fornecedor',
      url: 'https://supplier.example.com/catalog',
      imageHosts: ['images.example.com'],
    },
  ]);
  const product = {
    supplierId,
    sku: 'one',
    title: 'Produto real',
    description: 'Descrição',
    images: ['https://images.example.com/one.png'],
    costCents: 1000,
    priceCents: 2000,
    stock: 5,
    weightGrams: 300,
    dimensionsCm: { length: 10, width: 10, height: 10 },
    updatedAt: new Date(Date.now() - 1000).toISOString(),
    variants: [],
    marketplace: { categoryId: 10, brandId: 0, attributes: [] },
  };
  const prepared = publicationPayloadSchema.parse({
    item_name: product.title,
    description: product.description,
    category_id: 10,
    item_sku: product.sku,
    original_price: 20,
    normal_stock: 5,
    weight: 0.3,
    condition: 'NEW',
    item_status: 'NORMAL',
    image: { image_id_list: ['image-id'] },
    dimension: { package_length: 10, package_width: 10, package_height: 10 },
    logistic_info: [{ logistic_id: 1, enabled: true, is_free: false }],
    brand: { brand_id: 0, original_brand_name: '' },
  });
  let products: SupplierProduct[] = [product];
  let generatedAt = new Date().toISOString();
  try {
    let downloads = 0;
    const download = async () => {
      downloads += 1;
      return {
        bytes: Buffer.from(JSON.stringify({ generatedAt, complete: true, products })),
        contentType: 'application/json',
      };
    };
    process.env.SHOPEE_ASSISTED_SUPPLIER_ID = supplierId;
    await syncSupplierFeeds({ download });
    await syncSupplierFeeds({ download });
    expect(downloads).toBe(1);
    const [assisted] = await db
      .select()
      .from(supplierCatalog)
      .where(and(eq(supplierCatalog.supplierId, supplierId), eq(supplierCatalog.sku, 'one')));
    expect(assisted?.product.priceCents).toBe(2000);

    await db.insert(supplierFeedSubscriptions).values({ userId: id, supplierId });
    await syncSupplierFeeds({ download, prepare: async () => prepared });
    const [mapped] = await db
      .select()
      .from(supplierPublicationMappings)
      .where(
        and(eq(supplierPublicationMappings.userId, id), eq(supplierPublicationMappings.sku, 'one')),
      );
    expect(mapped?.payload.original_price).toBe(20);
    const newer = { ...product, priceCents: 3000, updatedAt: new Date().toISOString() };
    await db
      .update(supplierCatalog)
      .set({ product: newer, updatedAt: new Date(newer.updatedAt) })
      .where(and(eq(supplierCatalog.supplierId, supplierId), eq(supplierCatalog.sku, 'one')));
    await db
      .update(supplierFeedSubscriptions)
      .set({ updatedAt: null })
      .where(eq(supplierFeedSubscriptions.userId, id));
    await syncSupplierFeeds({ download, prepare: async () => prepared });
    const [current] = await db
      .select()
      .from(supplierCatalog)
      .where(and(eq(supplierCatalog.supplierId, supplierId), eq(supplierCatalog.sku, 'one')));
    expect(current?.product.priceCents).toBe(3000);
    products = [{ ...product, sku: 'stale-new-sku' }];
    generatedAt = new Date(Date.parse(generatedAt) - 1).toISOString();
    await db
      .update(supplierFeedSubscriptions)
      .set({ updatedAt: null })
      .where(eq(supplierFeedSubscriptions.userId, id));
    await syncSupplierFeeds({ download, prepare: async () => prepared });
    expect(
      await db
        .select()
        .from(supplierCatalog)
        .where(
          and(eq(supplierCatalog.supplierId, supplierId), eq(supplierCatalog.sku, 'stale-new-sku')),
        ),
    ).toHaveLength(0);
    const variant = {
      sku: 'one-blue',
      options: { Color: 'Blue' },
      costCents: 1000,
      priceCents: 3000,
      stock: 4,
    };
    const varied = {
      ...newer,
      stock: 0,
      variants: [variant],
      updatedAt: new Date().toISOString(),
    };
    products = [varied];
    generatedAt = varied.updatedAt;
    await db
      .update(supplierFeedSubscriptions)
      .set({ updatedAt: null })
      .where(eq(supplierFeedSubscriptions.userId, id));
    let attempted = 0;
    const newRefreshId = randomUUID();
    await syncSupplierFeeds({
      download,
      prepare: async () => {
        attempted++;
        await db
          .update(supplierFeedSubscriptions)
          .set({ refreshId: newRefreshId, updatedAt: null, failure: null })
          .where(eq(supplierFeedSubscriptions.userId, id));
        return { ...prepared, item_name: 'Obsolete preparation' };
      },
    });
    expect(attempted).toBe(1);
    const [renewed] = await db
      .select()
      .from(supplierFeedSubscriptions)
      .where(eq(supplierFeedSubscriptions.userId, id));
    expect(renewed).toMatchObject({ refreshId: newRefreshId, updatedAt: null, failure: null });
    const [unchanged] = await db
      .select()
      .from(supplierPublicationMappings)
      .where(
        and(eq(supplierPublicationMappings.userId, id), eq(supplierPublicationMappings.sku, 'one')),
      );
    expect(unchanged?.payload.item_name).toBe(prepared.item_name);
    await syncSupplierFeeds({
      download,
      prepare: async () => {
        const manual = { ...prepared, item_name: 'Manual correction' };
        await db
          .update(supplierPublicationMappings)
          .set({ payload: manual })
          .where(eq(supplierPublicationMappings.userId, id));
        return { ...prepared, item_name: 'Concurrent feed preparation' };
      },
    });
    const [corrected] = await db
      .select()
      .from(supplierPublicationMappings)
      .where(eq(supplierPublicationMappings.userId, id));
    expect(corrected?.payload.item_name).toBe('Manual correction');
    products = [];
    generatedAt = new Date().toISOString();
    await db
      .update(supplierFeedSubscriptions)
      .set({ updatedAt: null })
      .where(eq(supplierFeedSubscriptions.userId, id));
    await syncSupplierFeeds({ download, prepare: async () => prepared });
    const [removed] = await db
      .select()
      .from(supplierCatalog)
      .where(and(eq(supplierCatalog.supplierId, supplierId), eq(supplierCatalog.sku, 'one')));
    expect(removed?.product.stock).toBe(0);
    expect(removed?.product.variants[0]?.stock).toBe(0);
    expect(removed?.updatedAt.toISOString()).toBe(generatedAt);
  } finally {
    await db.delete(supplierCatalog).where(eq(supplierCatalog.supplierId, supplierId));
    await db
      .delete(supplierFeedWatermarks)
      .where(eq(supplierFeedWatermarks.supplierId, supplierId));
    if (previousFeeds === undefined) delete process.env.SUPPLIER_FEEDS;
    else process.env.SUPPLIER_FEEDS = previousFeeds;
    if (previousAssistedSupplier === undefined) delete process.env.SHOPEE_ASSISTED_SUPPLIER_ID;
    else process.env.SHOPEE_ASSISTED_SUPPLIER_ID = previousAssistedSupplier;
  }
});

const cloneSource = {
  item_id: 101,
  item_name: 'Anúncio original',
  description: 'Descrição',
  item_sku: 'original',
  category_id: 10,
  weight: 0.3,
  condition: 'NEW',
  item_status: 'NORMAL',
  image: { image_id_list: ['original-image'] },
  dimension: { package_length: 10, package_width: 10, package_height: 10 },
  logistic_info: [{ logistic_id: 1, enabled: true, is_free: false }],
  brand: { brand_id: 0, original_brand_name: '' },
  attribute_list: [],
  price_info: [{ currency: 'BRL', original_price: 20 }],
  stock_info_v2: { summary_info: { total_available_stock: 5 } },
};

function cloneDestination(itemId: number, template: PublicationPayload, status = 'NORMAL') {
  return {
    item_id: itemId,
    item_sku: template.item_sku,
    item_name: template.item_name,
    category_id: template.category_id,
    item_status: status,
    has_model: Boolean(template.variations),
    price_info: [{ currency: 'BRL', original_price: template.original_price }],
    stock_info_v2: { summary_info: { total_available_stock: template.normal_stock } },
  };
}

test('clone offers select BRL prices for both the parent and every variation', async () => {
  const source = {
    ...cloneSource,
    has_model: true,
    price_info: [
      { currency: 'USD', original_price: 5 },
      { currency: 'BRL', original_price: 29.99 },
    ],
  };
  const model = {
    model_sku: 'blue',
    tier_index: [0],
    price_info: [
      { currency: 'USD', original_price: 6 },
      { currency: 'BRL', original_price: 31.29 },
    ],
    stock_info_v2: { summary_info: { total_available_stock: 0 } },
  };
  const offer = await readCloneOffer(
    config,
    { shopId: 1, accessToken: 'test' },
    'owner',
    source.item_id,
    transport((url) =>
      url.pathname.endsWith('get_item_base_info')
        ? envelope({ item_list: [source] })
        : envelope({
            tier_variation: [{ name: 'Cor', option_list: [{ option: 'Azul' }] }],
            model: [model],
          }),
    ),
  );
  expect(offer.payload.original_price).toBe(29.99);
  expect(offer.payload.variations?.model).toEqual([
    { model_sku: 'blue', tier_index: [0], original_price: 31.29, normal_stock: 0 },
  ]);
});

test.each([
  ['duplicate item', [cloneSource, cloneSource]],
  ['unrelated item', [{ ...cloneSource, item_id: 102 }]],
  ['foreign currency', [{ ...cloneSource, price_info: [{ currency: 'USD', original_price: 20 }] }]],
  [
    'conflicting prices',
    [
      {
        ...cloneSource,
        price_info: [...cloneSource.price_info, { currency: 'BRL', original_price: 21 }],
      },
    ],
  ],
  ['missing variations', [{ ...cloneSource, has_model: true }]],
] as const)(
  'an invalid clone source cannot produce an approval offer (%s)',
  async (_label, rows) => {
    await rejection(
      readCloneOffer(
        config,
        { shopId: 1, accessToken: 'test' },
        'owner',
        cloneSource.item_id,
        transport((url) =>
          url.pathname.endsWith('get_item_base_info')
            ? envelope({ item_list: rows })
            : envelope({ tier_variation: [], model: [] }),
        ),
      ),
    );
  },
);

test('the clone worker stops when a confirmed variation price becomes ambiguous', async () => {
  const id = await account();
  const previousDuplication = process.env.SHOPEE_DUPLICATION_ENABLED;
  process.env.SHOPEE_DUPLICATION_ENABLED = 'true';
  try {
    const [connection] = await db
      .select()
      .from(shopeeConnections)
      .where(eq(shopeeConnections.userId, id));
    let priceInfo = [{ currency: 'BRL', original_price: 20 }];
    let writes = 0;
    const fetchSource = transport((url, init) => {
      if (init.method === 'POST') {
        writes++;
        return envelope({ item_id: 202 });
      }

      if (url.pathname.endsWith('get_item_base_info')) {
        return envelope({ item_list: [{ ...cloneSource, has_model: true }] });
      }

      if (url.pathname.endsWith('get_model_list')) {
        return envelope({
          tier_variation: [{ name: 'Cor', option_list: [{ option: 'Azul' }] }],
          model: [
            {
              model_sku: 'blue',
              tier_index: [0],
              price_info: priceInfo,
              stock_info_v2: { summary_info: { total_available_stock: 5 } },
            },
          ],
        });
      }

      throw new Error('Unexpected Shopee read');
    });
    const offer = await readCloneOffer(
      config,
      { shopId: connection!.shopId, accessToken: 'test-access' },
      id,
      cloneSource.item_id,
      fetchSource,
    );
    const jobId = await queueStoreChange(id, 'clone', {
      item_id: cloneSource.item_id,
      sourceFingerprint: offer.fingerprint,
      template: newCloneTemplate(offer, {}, randomUUID()),
    });
    priceInfo = [...priceInfo, { currency: 'BRL', original_price: 21 }];
    expect(await processStoreChange(fetchSource)).toBe(true);
    const [job] = await db
      .select()
      .from(storeAutomationJobs)
      .where(eq(storeAutomationJobs.id, jobId));
    expect(job?.status).toBe('blocked');
    expect(writes).toBe(0);
  } finally {
    if (previousDuplication === undefined) {
      delete process.env.SHOPEE_DUPLICATION_ENABLED;
    } else {
      process.env.SHOPEE_DUPLICATION_ENABLED = previousDuplication;
    }
  }
});

test('an acknowledged clone with mismatched stock keeps its item ID for reconciliation', async () => {
  const id = await account();
  const previousDuplication = process.env.SHOPEE_DUPLICATION_ENABLED;
  process.env.SHOPEE_DUPLICATION_ENABLED = 'true';
  try {
    const [connection] = await db
      .select()
      .from(shopeeConnections)
      .where(eq(shopeeConnections.userId, id));
    const offer = await readCloneOffer(
      config,
      { shopId: connection!.shopId, accessToken: 'test-access' },
      id,
      cloneSource.item_id,
      transport((url) =>
        url.pathname.endsWith('get_item_base_info')
          ? envelope({ item_list: [cloneSource] })
          : envelope({}),
      ),
    );
    const template = newCloneTemplate(offer, {}, randomUUID());
    const jobId = await queueStoreChange(id, 'clone', {
      item_id: cloneSource.item_id,
      sourceFingerprint: offer.fingerprint,
      template,
    });
    const destination = cloneDestination(202, template);
    let writes = 0;
    const fetcher = transport((url, init) => {
      if (init.method === 'POST') {
        writes++;
        expect(url.pathname).toEndWith('/add_item');
        return envelope({ item_id: 202 });
      }

      if (url.pathname.endsWith('get_model_list')) {
        return envelope({});
      }

      const item =
        url.searchParams.get('item_id_list') === '202'
          ? { ...destination, stock_info_v2: { summary_info: { total_available_stock: 4 } } }
          : cloneSource;
      return envelope({ item_list: [item] });
    });
    expect(await processStoreChange(fetcher)).toBe(true);
    const [job] = await db
      .select()
      .from(storeAutomationJobs)
      .where(eq(storeAutomationJobs.id, jobId));
    expect(job).toMatchObject({ status: 'unknown', result: { itemId: 202 } });
    expect(await processStoreChange(fetcher)).toBe(false);
    expect(
      await reconcileStoreChange(
        id,
        jobId,
        transport((url, init) => {
          expect(url.searchParams.get('item_id_list')).toBe('202');
          expect(init.method).toBe('GET');
          return envelope({ item_list: [destination] });
        }),
      ),
    ).toBe(true);
    expect(writes).toBe(1);
  } finally {
    if (previousDuplication === undefined) {
      delete process.env.SHOPEE_DUPLICATION_ENABLED;
    } else {
      process.env.SHOPEE_DUPLICATION_ENABLED = previousDuplication;
    }
  }
});

test('experimento confirma o preço exibido, não reenvia após timeout e concilia o novo SKU', async () => {
  const id = await account();
  const previousDuplication = process.env.SHOPEE_DUPLICATION_ENABLED;
  process.env.SHOPEE_DUPLICATION_ENABLED = 'true';
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, id));
  const access = { shopId: connection!.shopId, accessToken: 'test-access' };
  let sourceReads = 0;
  const fetchSource = transport((url) => {
    if (url.pathname.endsWith('get_item_base_info')) {
      sourceReads++;
      return envelope({ item_list: [cloneSource] });
    }

    if (url.pathname.endsWith('get_model_list')) return envelope({ tier_variation: [], model: [] });
    if (url.pathname.endsWith('get_category'))
      return envelope({ category_list: [{ category_id: 20, has_children: false }] });
    if (url.pathname.endsWith('get_attributes')) return envelope({ attribute_list: [] });
    throw new Error('Consulta inesperada');
  });
  try {
    const offer = await readCloneOffer(config, access, id, 101, fetchSource);
    const intent = randomUUID();
    const template = newCloneTemplate(
      offer,
      {
        item_name: 'Novo anúncio para comparar',
        category_id: 20,
        image: { image_id_list: ['new-image'] },
      },
      intent,
    );
    expect(template.item_sku).not.toBe('original');
    expect(newCloneTemplate(offer, {}, intent).item_sku).toBe(template.item_sku);
    const payload = { item_id: 101, sourceFingerprint: offer.fingerprint, template };
    const jobId = await queueStoreChange(id, 'clone', payload);
    sourceReads = 0;
    let writes = 0;
    await processStoreChange(
      transport((url, init) => {
        if (url.pathname.endsWith('add_item')) {
          writes++;
          expect(JSON.parse(String(init.body)).item_sku).toBe(template.item_sku);
          throw new Error('Resposta perdida');
        }
        return fetchSource(url, init);
      }),
    );
    const [job] = await db
      .select()
      .from(storeAutomationJobs)
      .where(eq(storeAutomationJobs.id, jobId));
    expect(job?.status).toBe('unknown');
    expect(sourceReads).toBe(1);
    expect(writes).toBe(1);
    expect(await queueStoreChange(id, 'clone', payload)).toBe(jobId);
    expect(await processStoreChange(fetchSource)).toBe(false);
    const destination = cloneDestination(202, template);
    const verify = (item: typeof destination) =>
      reconcileStoreChange(
        id,
        jobId,
        transport((url, init) => {
          expect(init.method).toBe('GET');
          return url.pathname.endsWith('get_item_list')
            ? envelope({ item: [{ item_id: item.item_id }], has_next_page: false })
            : envelope({ item_list: [item] });
        }),
      );
    expect(await verify({ ...destination, item_id: 101 })).toBe(false);
    expect(await verify({ ...destination, category_id: 10 })).toBe(false);
    expect(
      await verify({
        ...destination,
        price_info: [{ currency: 'BRL', original_price: 20.01 }],
      }),
    ).toBe(false);
    expect(
      await verify({
        ...destination,
        stock_info_v2: { summary_info: { total_available_stock: 4 } },
      }),
    ).toBe(false);
    expect(await verify(destination)).toBe(true);
    expect(writes).toBe(1);
    expect(await queueStoreChange(id, 'clone', payload)).toBe(jobId);
    const runId = randomUUID();
    await db.insert(shopeeCollectionRuns).values({
      id: runId,
      userId: id,
      shopId: access.shopId,
      applicationId: 'live:123',
      authorizationId: connection!.authorizationId,
      status: 'completed',
      startedAt: new Date(Date.now() + 1000),
      completedAt: new Date(Date.now() + 1000),
    });
    await db.insert(shopeeMetricSnapshots).values([
      { runId, itemId: 101, title: 'Original', categoryId: 10, views: 10 },
      { runId, itemId: 202, title: 'Novo', categoryId: 20, views: 0 },
    ]);
    await db
      .delete(manualProductGrants)
      .where(
        and(eq(manualProductGrants.userId, id), eq(manualProductGrants.product, 'loja-pronta')),
      );
    await startReadyCloneExperiments(id, runId);
    await startReadyCloneExperiments(id, runId);
    const experiments = await db
      .select()
      .from(assistantCategoryExperiments)
      .where(eq(assistantCategoryExperiments.userId, id));
    expect(experiments).toHaveLength(1);
    expect(experiments[0]?.baselineRunId).toBe(runId);

    await db
      .delete(assistantCategoryExperiments)
      .where(eq(assistantCategoryExperiments.userId, id));
    const newAuthorization = randomUUID();
    await db
      .update(shopeeConnections)
      .set({ authorizationId: newAuthorization })
      .where(eq(shopeeConnections.userId, id));
    await startReadyCloneExperiments(id, runId);
    await db
      .update(shopeeCollectionRuns)
      .set({ authorizationId: newAuthorization })
      .where(eq(shopeeCollectionRuns.id, runId));
    await startReadyCloneExperiments(id, runId);
    expect(
      await db
        .select()
        .from(assistantCategoryExperiments)
        .where(eq(assistantCategoryExperiments.userId, id)),
    ).toEqual([]);

    await db
      .update(storeAutomationJobs)
      .set({ authorizationId: newAuthorization, result: { itemId: 101 } })
      .where(eq(storeAutomationJobs.id, jobId));
    await startReadyCloneExperiments(id, runId);
    expect(
      await db
        .select()
        .from(assistantCategoryExperiments)
        .where(eq(assistantCategoryExperiments.userId, id)),
    ).toEqual([]);

    await db
      .update(storeAutomationJobs)
      .set({ result: { itemId: 202 } })
      .where(eq(storeAutomationJobs.id, jobId));
    await db
      .delete(manualProductGrants)
      .where(and(eq(manualProductGrants.userId, id), eq(manualProductGrants.product, 'sll')));
    await startReadyCloneExperiments(id, runId);
    expect(
      await db
        .select()
        .from(assistantCategoryExperiments)
        .where(eq(assistantCategoryExperiments.userId, id)),
    ).toEqual([]);
  } finally {
    if (previousDuplication === undefined) delete process.env.SHOPEE_DUPLICATION_ENABLED;
    else process.env.SHOPEE_DUPLICATION_ENABLED = previousDuplication;
  }
});

test.each([
  'connected',
  'disconnected',
  'lost response',
  'rejected',
  'model drift',
  'already active',
  'session revoked',
] as const)(
  'clone activation preserves authorization and avoids duplicate sends (%s)',
  async (link) => {
    const id = await account();
    const previousSetting = process.env.SHOPEE_DUPLICATION_ENABLED;
    process.env.SHOPEE_DUPLICATION_ENABLED = 'true';
    const variations = {
      tier_variation: [{ name: 'Cor', option_list: [{ option: 'Azul' }] }],
      model: [{ model_sku: 'new-blue', tier_index: [0], original_price: 20, normal_stock: 5 }],
    };
    const template = publicationPayloadSchema.parse({
      item_name: 'Novo anúncio',
      description: 'Descrição',
      category_id: 20,
      item_sku: `new-${id}`,
      original_price: 20,
      normal_stock: 5,
      weight: 0.3,
      condition: 'NEW',
      item_status: 'NORMAL',
      image: { image_id_list: ['image-id'] },
      dimension: { package_length: 10, package_width: 10, package_height: 10 },
      logistic_info: [{ logistic_id: 1, enabled: true, is_free: false }],
      brand: { brand_id: 0, original_brand_name: '' },
      variations,
    });
    try {
      const jobId = await queueStoreChange(id, 'clone', {
        item_id: 101,
        sourceFingerprint: 'a'.repeat(64),
        template,
      });
      await db
        .update(storeAutomationJobs)
        .set({ status: 'unknown', result: { itemId: 303 } })
        .where(eq(storeAutomationJobs.id, jobId));
      let writes = 0;
      let active = link === 'already active';
      const sessionId = link === 'session revoked' ? await studentSession(id) : undefined;
      const readModels = Promise.withResolvers<void>();
      let modelReads = 0;
      const fetcher = transport(async (url, init) => {
        if (init.method === 'POST') {
          writes++;
          expect(url.pathname).toBe('/api/v2/product/update_item');
          expect(JSON.parse(String(init.body))).toEqual({ item_id: 303, item_status: 'NORMAL' });
          if (link === 'lost response') {
            throw new Error('Activation response was lost');
          }

          if (link === 'rejected' && writes === 1) {
            return Response.json({ error: 'permission_denied' });
          }

          active = true;
          return envelope({});
        }
        if (url.pathname.endsWith('get_item_base_info')) {
          return envelope({
            item_list: [cloneDestination(303, template, active ? 'NORMAL' : 'UNLIST')],
          });
        }

        if (url.pathname.endsWith('get_model_list')) {
          if (sessionId) {
            await db.delete(session).where(eq(session.id, sessionId));
          }

          if (link === 'disconnected') {
            await removeShopeeConnection(id, config);
          }

          if (link === 'connected') {
            modelReads++;
            if (modelReads === 2) {
              readModels.resolve();
            }

            await readModels.promise;
          }

          return envelope({
            tier_variation: variations.tier_variation,
            model: [
              {
                model_sku: 'new-blue',
                tier_index: [0],
                price_info: [{ original_price: active && link === 'model drift' ? 20.01 : 20 }],
                stock_info_v2: { summary_info: { total_available_stock: 5 } },
              },
            ],
          });
        }
        throw new Error('Consulta inesperada');
      });
      if (link === 'connected') {
        const settled = await Promise.allSettled([
          finishClonedVariations(id, jobId, fetcher),
          finishClonedVariations(id, jobId, fetcher),
        ]);
        expect(settled.filter((outcome) => outcome.status === 'fulfilled')).toEqual([
          { status: 'fulfilled', value: true },
        ]);
        expect(await finishClonedVariations(id, jobId, fetcher)).toBe(false);
        expect(writes).toBe(1);
      } else if (link === 'lost response') {
        await rejection(finishClonedVariations(id, jobId, fetcher));
        expect(await finishClonedVariations(id, jobId, fetcher)).toBe(false);
        expect(writes).toBe(1);
        const [job] = await db
          .select()
          .from(storeAutomationJobs)
          .where(eq(storeAutomationJobs.id, jobId));
        expect(job).toMatchObject({ status: 'unknown', failure: 'activation-uncertain' });
        expect(
          await reconcileStoreChange(
            id,
            jobId,
            transport((url, init) => {
              expect(init.method).toBe('GET');
              if (url.pathname.endsWith('get_item_list')) {
                return envelope({ item: [{ item_id: 303 }], has_next_page: false });
              }

              if (url.pathname.endsWith('get_item_base_info')) {
                return envelope({
                  item_list: [cloneDestination(303, template)],
                });
              }

              return fetcher(url, init);
            }),
          ),
        ).toBe(true);
      } else if (link === 'rejected') {
        await rejection(finishClonedVariations(id, jobId, fetcher));
        expect(await finishClonedVariations(id, jobId, fetcher)).toBe(true);
        expect(writes).toBe(2);
      } else if (link === 'model drift') {
        expect(await finishClonedVariations(id, jobId, fetcher)).toBe(false);
        expect(await finishClonedVariations(id, jobId, fetcher)).toBe(false);
        expect(writes).toBe(1);
        const [job] = await db
          .select()
          .from(storeAutomationJobs)
          .where(eq(storeAutomationJobs.id, jobId));
        expect(job).toMatchObject({ status: 'unknown', failure: 'activation-uncertain' });
      } else if (link === 'already active') {
        expect(await finishClonedVariations(id, jobId, fetcher)).toBe(false);
        expect(await reconcileStoreChange(id, jobId, fetcher)).toBe(true);
        expect(writes).toBe(0);
      } else {
        await rejection(finishClonedVariations(id, jobId, fetcher, sessionId));
        expect(writes).toBe(0);
      }
    } finally {
      if (previousSetting === undefined) delete process.env.SHOPEE_DUPLICATION_ENABLED;
      else process.env.SHOPEE_DUPLICATION_ENABLED = previousSetting;
    }
  },
);

test('automatic brand publication is independent of product publication and confirms remote fields', async () => {
  const id = await account();
  const brand = {
    name: 'Automatic store',
    description: 'Approved description',
    logoImage: `logos/${id}/test.png`,
  };
  const sourceFingerprint = brandFingerprint(brand);
  await db.insert(storeBrand).values({
    userId: id,
    ...brand,
    completedAt: new Date(),
    publicationFingerprint: sourceFingerprint,
  });
  const png = await sharp({ create: { width: 50, height: 50, channels: 4, background: '#ffffff' } })
    .png()
    .toBuffer();
  let uploads = 0;
  let writes = 0;
  let profile: Record<string, unknown> = { shop_name: 'Previous' };
  const fetcher = transport((url, init) => {
    if (url.pathname.endsWith('upload_image')) {
      uploads++;
      return envelope({
        image_info: {
          image_id: 'image-one',
          image_url_list: [{ image_url: 'https://images.example.com/one.jpg' }],
        },
      });
    }
    if (url.pathname.endsWith('get_profile')) return envelope(profile);
    if (url.pathname.endsWith('update_profile')) {
      writes++;
      profile = JSON.parse(String(init.body));
      return envelope({});
    }
    throw new Error('Unexpected endpoint');
  });
  process.env.SHOPEE_PUBLICATION_ENABLED = 'false';
  try {
    expect(await queueAutomaticBrands(fetcher, async () => png)).toBe(1);
    expect(await queueAutomaticBrands(fetcher, async () => png)).toBe(0);
    expect(uploads).toBe(1);
    await processStoreChange(fetcher);
    const [job] = await db
      .select()
      .from(storeAutomationJobs)
      .where(eq(storeAutomationJobs.userId, id));
    expect(job?.status).toBe('completed');
    expect(profile.shop_name).toBe(brand.name);
    expect(profile.description).toBe(brand.description);
    expect(writes).toBe(1);
    expect(await queueAutomaticBrands(fetcher, async () => png)).toBe(0);
    await db
      .update(storeBrand)
      .set({ description: 'Unapproved edit', publicationFingerprint: null })
      .where(eq(storeBrand.userId, id));
    expect(await queueAutomaticBrands(fetcher, async () => png)).toBe(0);
    await rejection(queueApprovedBrand(id, fetcher, async () => png));
  } finally {
    process.env.SHOPEE_PUBLICATION_ENABLED = 'true';
  }
});

test('a brand prepared under an earlier authorization cannot upload or queue after reconnection', async () => {
  const id = await account();
  const brand = {
    name: 'Race store',
    description: 'Approved description',
    logoImage: `logos/${id}/race.png`,
  };
  const fingerprint = brandFingerprint(brand);
  await db
    .insert(storeBrand)
    .values({ userId: id, ...brand, completedAt: new Date(), publicationFingerprint: fingerprint });
  const png = await sharp({ create: { width: 24, height: 24, channels: 3, background: '#ffffff' } })
    .png()
    .toBuffer();
  const reconnect = () =>
    db
      .update(shopeeConnections)
      .set({ authorizationId: randomUUID() })
      .where(eq(shopeeConnections.userId, id));
  let uploads = 0;
  const fetcher = transport(async (url) => {
    expect(url.pathname).toEndWith('upload_image');
    uploads++;
    // Change the authorization before preparation tries to persist the job.
    await reconnect();
    return envelope({
      image_info: {
        image_id: 'logo',
        image_url_list: [{ image_url: 'https://images.example.com/logo.jpg' }],
      },
    });
  });
  await rejection(
    queueApprovedBrand(id, fetcher, async () => {
      await reconnect();
      return png;
    }),
  );
  expect(uploads).toBe(0);
  await rejection(queueApprovedBrand(id, fetcher, async () => png));
  expect(uploads).toBe(1);
  expect(
    await db.select().from(storeAutomationJobs).where(eq(storeAutomationJobs.userId, id)),
  ).toHaveLength(0);
  await db.delete(storeBrand).where(eq(storeBrand.userId, id));
});

test.each(['replaced authorization', 'missing authorization'] as const)(
  'an approved brand can be prepared again after a job is blocked for %s',
  async (reason) => {
    const id = await account();
    const brand = {
      name: 'Reconnect store',
      description: 'Approved description',
      logoImage: `logos/${id}/retry.png`,
    };
    const fingerprint = brandFingerprint(brand);
    await db.insert(storeBrand).values({
      userId: id,
      ...brand,
      completedAt: new Date(),
      publicationFingerprint: fingerprint,
    });
    const payload = {
      shop_name: brand.name,
      description: brand.description,
      shop_logo: 'https://images.example.com/logo.jpg',
    };
    const oldId = await queueStoreChange(id, 'brand', payload, fingerprint);
    const authorizationId = randomUUID();
    if (reason === 'replaced authorization') {
      await db
        .update(shopeeConnections)
        .set({ authorizationId })
        .where(eq(shopeeConnections.userId, id));
    } else {
      await db
        .update(storeAutomationJobs)
        .set({ authorizationId: null })
        .where(eq(storeAutomationJobs.id, oldId));
    }
    let calls = 0;
    const fetcher = transport(() => {
      calls++;
      return envelope({});
    });
    await processStoreChange(fetcher);
    expect(calls).toBe(0);
    const [blocked] = await db
      .select()
      .from(storeAutomationJobs)
      .where(eq(storeAutomationJobs.id, oldId));
    expect(blocked?.status).toBe('blocked');
    expect(await retryStoreBrand(id, oldId)).toBe(false);
    const freshId = await queueStoreChange(id, 'brand', payload, fingerprint);
    expect(freshId).not.toBe(oldId);
    const [fresh] = await db
      .select()
      .from(storeAutomationJobs)
      .where(eq(storeAutomationJobs.id, freshId));
    expect(fresh).toMatchObject({ status: 'pending' });
    expect(fresh?.authorizationId).toBeString();
    if (reason === 'replaced authorization') {
      expect(fresh?.authorizationId).toBe(authorizationId);
    }
    await processStoreChange(
      transport((url, init) => {
        if (init.method === 'POST') {
          calls++;
        }

        return envelope(url.pathname.endsWith('get_profile') ? payload : {});
      }),
    );
    expect(calls).toBe(1);
    const [completed] = await db
      .select({ status: storeAutomationJobs.status })
      .from(storeAutomationJobs)
      .where(eq(storeAutomationJobs.id, freshId));
    expect(completed?.status).toBe('completed');
  },
);

test('listing writes stop when access is revoked during the baseline read', async () => {
  const id = await account();
  const jobId = await queueStoreChange(id, 'edit', { item_id: 61, item_name: 'New title' });
  let writes = 0;
  await processStoreChange(
    transport(async (url, init) => {
      if (init.method === 'POST') {
        writes++;
        return envelope({});
      }

      expect(url.pathname).toEndWith('get_item_base_info');
      await db
        .delete(manualProductGrants)
        .where(and(eq(manualProductGrants.userId, id), eq(manualProductGrants.product, 'sll')));
      return envelope({ item_list: [{ item_id: 61, item_name: 'Old title' }] });
    }),
  );
  const [job] = await db
    .select({ status: storeAutomationJobs.status })
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(job?.status).toBe('blocked');
  expect(writes).toBe(0);
});

test('a queued listing change stops if the account loses access to the Pri experience', async () => {
  const id = await account();
  const jobId = await queueStoreChange(id, 'edit', { item_id: 61, item_name: 'After' });
  let writes = 0;
  await processStoreChange(
    transport(async (_url, init) => {
      if (init.method === 'POST') {
        writes++;
        return envelope({});
      }

      await db.insert(studentExperiences).values({ userId: id, expert: 'ze', manualExpert: 'ze' });
      return envelope({ item_list: [{ item_id: 61, item_name: 'Before' }] });
    }),
  );
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(job?.status).toBe('blocked');
  expect(writes).toBe(0);
});

test('an obsolete approved snapshot never reaches Shopee and a successful write still needs read-back', async () => {
  const id = await account();
  const brand = {
    name: 'Original store',
    description: 'Original description',
    logoImage: `logos/${id}/test.png`,
  };
  const fingerprint = brandFingerprint(brand);
  await db
    .insert(storeBrand)
    .values({ userId: id, ...brand, completedAt: new Date(), publicationFingerprint: fingerprint });
  const payload = {
    shop_name: brand.name,
    description: brand.description,
    shop_logo: 'https://images.example.com/logo.jpg',
  };
  const jobId = await queueStoreChange(id, 'brand', payload, fingerprint);
  await db
    .update(storeBrand)
    .set({ publicationFingerprint: null })
    .where(eq(storeBrand.userId, id));
  let writes = 0;
  const fetcher = transport((url) => {
    if (url.pathname.endsWith('get_profile')) return envelope({ shop_name: 'Previous' });
    writes++;
    return envelope({});
  });
  await processStoreChange(fetcher);
  const [obsolete] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(obsolete?.status).toBe('blocked');
  expect(writes).toBe(0);
  const second = await account();
  const secondId = await queueStoreChange(second, 'brand', payload);
  await processStoreChange(fetcher);
  const [unconfirmed] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, secondId));
  expect(unconfirmed?.status).toBe('unknown');
  expect(writes).toBe(1);
  expect(
    await reconcileStoreChange(
      second,
      secondId,
      transport(() => envelope(payload)),
    ),
  ).toBe(true);
  expect(writes).toBe(1);
});

test('a rejected read-back after an acknowledged profile write remains uncertain', async () => {
  const id = await account();
  const payload = {
    shop_name: 'Read-back store',
    description: 'Description',
    shop_logo: 'https://images.example.com/read-back.jpg',
  };
  const jobId = await queueStoreChange(id, 'brand', payload);
  let reads = 0;
  let writes = 0;
  await processStoreChange(
    transport((url) => {
      if (url.pathname.endsWith('get_profile')) {
        reads++;
        return reads === 1
          ? envelope({ shop_name: 'Before' })
          : Response.json({ error: 'permission_denied' });
      }
      writes++;
      return envelope({});
    }),
  );
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.id, jobId));
  expect(job?.status).toBe('unknown');
  expect(writes).toBe(1);
  expect(
    await reconcileStoreChange(
      id,
      jobId,
      transport(() => envelope(payload)),
    ),
  ).toBe(true);
  expect(writes).toBe(1);
});

test.each(['same-destination', 'different-shop', 'different-application'])(
  'confirmed brand queue scopes unresolved writes to the current destination (%s)',
  async (destination) => {
    const id = await account();
    const [connection] = await db
      .select()
      .from(shopeeConnections)
      .where(eq(shopeeConnections.userId, id));
    const brand = {
      name: 'Current store',
      description: 'Current approved description',
      logoImage: `logos/${id}/current.png`,
    };
    const fingerprint = brandFingerprint(brand);
    await db.insert(storeBrand).values({
      userId: id,
      ...brand,
      completedAt: new Date(),
      publicationFingerprint: fingerprint,
    });
    const payload = {
      shop_name: brand.name,
      description: brand.description,
      shop_logo: 'https://images.example.com/current.jpg',
    };
    const [oldJob] = await db
      .insert(storeAutomationJobs)
      .values({
        userId: id,
        shopId: String(connection!.shopId + (destination === 'different-shop' ? 1000 : 0)),
        applicationId: destination === 'different-application' ? 'live:456' : 'live:123',
        kind: 'brand',
        status: 'unknown',
        sourceFingerprint: 'previous-brand',
        payload: { ...payload, shop_name: 'Previous store' },
      })
      .returning();
    if (destination === 'same-destination') {
      expect(await rejectionMessage(queueStoreChange(id, 'brand', payload, fingerprint))).toContain(
        'Confira o envio anterior.',
      );
    } else {
      const jobId = await queueStoreChange(id, 'brand', payload, fingerprint);
      expect(await queueStoreChange(id, 'brand', payload, fingerprint)).toBe(jobId);
      const [queued] = await db
        .select()
        .from(storeAutomationJobs)
        .where(eq(storeAutomationJobs.id, jobId));
      expect(queued).toMatchObject({
        shopId: String(connection!.shopId),
        applicationId: 'live:123',
        status: 'pending',
      });
      await db
        .update(storeAutomationJobs)
        .set({ status: 'completed' })
        .where(eq(storeAutomationJobs.id, jobId));
    }
    const [preserved] = await db
      .select()
      .from(storeAutomationJobs)
      .where(eq(storeAutomationJobs.id, oldJob!.id));
    expect(preserved?.status).toBe('unknown');
    expect(preserved?.payload).toEqual(oldJob!.payload);
  },
);

test('automatic brand scanning ignores old destinations but preserves their uncertain results', async () => {
  const id = await account();
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, id));
  const brand = {
    name: 'Reconnected store',
    description: 'Approved for the current destination',
    logoImage: `logos/${id}/reconnected.png`,
  };
  const fingerprint = brandFingerprint(brand);
  await db.insert(storeBrand).values({
    userId: id,
    ...brand,
    completedAt: new Date(),
    publicationFingerprint: fingerprint,
  });
  const oldJobs = await db
    .insert(storeAutomationJobs)
    .values(
      [
        { shopId: String(connection!.shopId + 1000), applicationId: 'live:123' },
        { shopId: String(connection!.shopId), applicationId: 'live:456' },
      ].map((destination) => ({
        ...destination,
        userId: id,
        kind: 'brand' as const,
        status: 'unknown' as const,
        sourceFingerprint: fingerprint,
        payload: { shop_name: brand.name, description: brand.description, shop_logo: 'old-logo' },
      })),
    )
    .returning();
  const png = await sharp({ create: { width: 50, height: 50, channels: 4, background: '#ffffff' } })
    .png()
    .toBuffer();
  let uploads = 0;
  const fetcher = transport((url) => {
    if (!url.pathname.endsWith('upload_image')) throw new Error('Unexpected write or read');
    uploads++;
    return envelope({
      image_info: {
        image_id: 'reconnected-image',
        image_url_list: [{ image_url: 'https://images.example.com/reconnected.jpg' }],
      },
    });
  });
  expect(await queueAutomaticBrands(fetcher, async () => png)).toBe(1);
  expect(await queueAutomaticBrands(fetcher, async () => png)).toBe(0);
  expect(uploads).toBe(1);
  const jobs = await db
    .select()
    .from(storeAutomationJobs)
    .where(eq(storeAutomationJobs.userId, id));
  expect(jobs).toHaveLength(3);
  expect(jobs.find((job) => job.status === 'pending')).toMatchObject({
    shopId: String(connection!.shopId),
    applicationId: 'live:123',
    sourceFingerprint: fingerprint,
  });
  expect(jobs.filter((job) => oldJobs.some((old) => old.id === job.id))).toEqual(
    expect.arrayContaining(oldJobs),
  );
  await db
    .update(storeAutomationJobs)
    .set({ status: 'completed' })
    .where(and(eq(storeAutomationJobs.userId, id), eq(storeAutomationJobs.status, 'pending')));
});
