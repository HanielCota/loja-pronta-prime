import { randomUUID } from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '@/server/db';
import {
  assistantJobs,
  assistedDeliveries,
  assistantPublicationBatches,
  assistantPublicationItems,
  shopeeConnections,
  supplierCatalog,
  supplierPublicationMappings,
  stores,
} from '@/server/db/schema';
import { canUseShopee, shopeeApplicationId } from '@/features/shopee/authorization';
import { findListingsBySku } from '@/features/shopee/server/listing-search';
import {
  guardShopeeWrites,
  readShopeeAccess,
  shopeeConnectionFor,
} from '@/features/shopee/server/connection';
import {
  addShopeeItem,
  readShopeeResource,
  writeShopeeResource,
} from '@/features/shopee/server/resources';
import { getShopeeConfiguration, ShopeeApiError } from '@/features/shopee/server/client';
import { prepareSupplierProduct } from '@/features/shopee/catalog';
import { z } from 'zod';
import { matchesSupplierOffer } from '../supplier-offer';
import {
  publishProductVariations,
  readProductModels,
  modelsMatchPublication,
} from '@/features/shopee/server/variations';
import { assistantAccount, assertAssistantAccess, collectStoreMetrics } from './metrics';
import {
  batchObservationState,
  DAY_MS,
  counterDifference,
  INITIAL_PRODUCTS,
  OBSERVATION_DAYS,
  publicationPayloadSchema,
  validateInitialSelection,
  type BatchAnalysis,
} from '../model';

import { publicationOfferFingerprint, type PublicationSelection } from '../publication-selection';
import { startReadyCloneExperiments } from './clone-observation';
import { canPublishSupplierOffers } from './supplier-publication-policy';
import { readPublicationObservation } from './publication-observation';
import { assistantFailureDetails } from './job-failure';
import {
  activeAssistantJobLease,
  AssistantJobLeaseLostError,
  renewAssistantJobLease,
  requireAssistantJobLease,
  type AssistantJob as Job,
} from './job-lease';

const ACTIVATION_UNCERTAIN = 'activation-uncertain';
const runningCollection = alias(assistantJobs, 'running_collection');
const publicationItemIdSchema = z.uuid();

async function scheduleNextCollection(
  job: Pick<Job, 'id' | 'userId' | 'collectionAuthorizationId'>,
  tx: Pick<typeof db, 'insert' | 'select'>,
) {
  const authorizationId = job.collectionAuthorizationId;
  if (authorizationId) {
    const [active] = await tx
      .select({ id: shopeeConnections.authorizationId })
      .from(shopeeConnections)
      .where(
        and(
          eq(shopeeConnections.userId, job.userId),
          eq(shopeeConnections.authorizationId, authorizationId),
          isNull(shopeeConnections.revokedAt),
        ),
      );
    if (!active) {
      return;
    }
  }

  // An early refresh should keep the next periodic run on its existing schedule.
  const [pending] = await tx
    .select({ id: assistantJobs.id })
    .from(assistantJobs)
    .where(
      and(
        eq(assistantJobs.userId, job.userId),
        eq(assistantJobs.kind, 'collect'),
        eq(assistantJobs.status, 'pending'),
        authorizationId
          ? eq(assistantJobs.collectionAuthorizationId, authorizationId)
          : isNull(assistantJobs.collectionAuthorizationId),
        gt(assistantJobs.runAt, sql`statement_timestamp()`),
      ),
    )
    .limit(1);
  if (pending) {
    return;
  }

  await tx
    .insert(assistantJobs)
    .values({
      userId: job.userId,
      kind: 'collect',
      runAt: sql`statement_timestamp() + interval '6 hours'`,
      collectionAuthorizationId: authorizationId,
      recurringCollection: true,
      deduplicationKey: `collect:scheduled:${job.id}`,
    })
    .onConflictDoNothing();
}

class OperationBlocked extends Error {
  constructor(
    public readonly reason: string,
    options?: ErrorOptions,
  ) {
    super(reason, options);
  }
}
const connectionMatches = (
  shop: { shopId: number },
  config: Parameters<typeof shopeeApplicationId>[0],
  record: { shopId: number; applicationId: string },
) => shop.shopId === record.shopId && shopeeApplicationId(config) === record.applicationId;

export async function createPublicationBatch(
  userId: string,
  keys: PublicationSelection[],
  strategy: 'varied' | 'niche',
  kind: 'initial' | 'expansion' = 'initial',
) {
  if (
    kind === 'initial'
      ? !validateInitialSelection(keys.map((key) => JSON.stringify(key.slice(0, 2))))
      : keys.length < 1 ||
        keys.length > 50 ||
        new Set(keys.map((key) => JSON.stringify(key.slice(0, 2)))).size !== keys.length
  )
    throw new OperationBlocked('selection');
  const config = await assertAssistantAccess(userId, 'loja-pronta');
  if (!canPublishSupplierOffers(userId)) {
    throw new OperationBlocked('publication-disabled');
  }

  const shop = await readShopeeAccess(userId, config);
  if (!canPublishSupplierOffers(userId, shop.shopId)) {
    throw new OperationBlocked('publication-disabled');
  }

  const appId = shopeeApplicationId(config);
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`assistant-publication:${userId}`}))`,
    );
    const [assisted] = await tx
      .select({ id: assistedDeliveries.id })
      .from(assistedDeliveries)
      .where(eq(assistedDeliveries.userId, userId));
    if (assisted) throw new OperationBlocked('assisted-delivery');
    const [store] = await tx.select().from(stores).where(eq(stores.userId, userId));
    if (!store || store.phase < 5) throw new OperationBlocked('stage');
    const [initial] = await tx
      .select()
      .from(assistantPublicationBatches)
      .where(
        and(
          eq(assistantPublicationBatches.userId, userId),
          eq(assistantPublicationBatches.shopId, shop.shopId),
          eq(assistantPublicationBatches.applicationId, appId),
          eq(assistantPublicationBatches.kind, 'initial'),
        ),
      );
    if (kind === 'initial' && initial) return initial.id;
    if (kind === 'expansion' && initial?.status !== 'evaluated')
      throw new OperationBlocked('observation');
    const [connection] = await tx
      .select({ authorizationId: shopeeConnections.authorizationId })
      .from(shopeeConnections)
      .where(
        and(
          shopeeConnectionFor(userId, appId),
          eq(shopeeConnections.shopId, shop.shopId),
          eq(shopeeConnections.authorizationId, shop.authorizationId),
          isNull(shopeeConnections.revokedAt),
        ),
      )
      .for('share');
    if (!connection) {
      throw new OperationBlocked('connection-changed');
    }

    const prepared = [];
    const checkedAt = new Date();
    for (const [supplierId, sku, expectedOffer] of keys.toSorted((a, b) =>
      JSON.stringify(a.slice(0, 2)).localeCompare(JSON.stringify(b.slice(0, 2))),
    )) {
      const [catalog] = await tx
        .select()
        .from(supplierCatalog)
        .where(and(eq(supplierCatalog.supplierId, supplierId), eq(supplierCatalog.sku, sku)))
        .for('share');
      const [mapping] = await tx
        .select()
        .from(supplierPublicationMappings)
        .where(
          and(
            eq(supplierPublicationMappings.userId, userId),
            eq(supplierPublicationMappings.supplierId, supplierId),
            eq(supplierPublicationMappings.sku, sku),
            eq(supplierPublicationMappings.shopId, shop.shopId),
            eq(supplierPublicationMappings.applicationId, appId),
          ),
        )
        .for('share');
      if (!catalog || !mapping) throw new OperationBlocked('catalog-mapping');
      const product = prepareSupplierProduct(catalog.product, checkedAt);
      if (product.status !== 'prepared' || !('product' in product))
        throw new OperationBlocked('catalog-stale');
      const payload = publicationPayloadSchema.parse(mapping.payload);
      if (
        publicationOfferFingerprint(payload, {
          userId,
          shopId: shop.shopId,
          applicationId: appId,
          authorizationId: connection.authorizationId,
        }) !== expectedOffer
      )
        throw new OperationBlocked('offer-changed');
      if (!matchesSupplierOffer(payload, product.product))
        throw new OperationBlocked('catalog-price');
      prepared.push({ supplierId, sku, payload });
    }
    const allSkus = prepared.flatMap((item) => [
      item.sku,
      ...(item.payload.variations?.model.map((model) => model.model_sku) ?? []),
    ]);
    if (new Set(allSkus).size !== allSkus.length) throw new OperationBlocked('selection');
    const categories = new Set(prepared.map((item) => item.payload.category_id));
    if (
      (strategy === 'niche' && categories.size !== 1) ||
      (strategy === 'varied' && kind === 'initial' && categories.size < 2)
    )
      throw new OperationBlocked('categories');
    const [batch] = await tx
      .insert(assistantPublicationBatches)
      .values({ userId, shopId: shop.shopId, applicationId: appId, strategy, kind })
      .returning();
    if (!batch) throw new Error('Lote não criado.');
    const items = prepared.map((item) => ({
      id: randomUUID(),
      batchId: batch.id,
      userId,
      shopId: shop.shopId,
      applicationId: appId,
      authorizationId: connection.authorizationId,
      ...item,
    }));
    await tx.insert(assistantPublicationItems).values(items);
    await tx.insert(assistantJobs).values(
      items.map(({ id }) => ({
        userId,
        kind: 'publish' as const,
        deduplicationKey: `publish:${id}`,
        payload: { itemId: id },
      })),
    );
    return batch.id;
  });
}

/** Cap retries so one repeatedly interrupted read cannot monopolize the worker. */
export const MAX_INTERRUPTED_ATTEMPTS = 3;

/** Recover expired work without replaying an external write that may have been sent. */
export async function claimAssistantJob(reference?: Date) {
  if (reference && !Number.isFinite(reference.getTime())) {
    throw new RangeError('Invalid assistant job reference time.');
  }

  return db.transaction(
    async (tx) => {
      const now = reference ?? sql`statement_timestamp()`;
      const expiredLease = or(isNull(assistantJobs.leaseUntil), lte(assistantJobs.leaseUntil, now));
      const interrupted = await tx
        .select()
        .from(assistantJobs)
        .where(
          and(eq(assistantJobs.status, 'running'), eq(assistantJobs.kind, 'publish'), expiredLease),
        )
        .for('update', { skipLocked: true });
      for (const job of interrupted) {
        const itemId = publicationItemIdSchema.safeParse(job.payload.itemId);
        const [item] = itemId.success
          ? await tx
              .select()
              .from(assistantPublicationItems)
              .where(
                and(
                  eq(assistantPublicationItems.id, itemId.data),
                  eq(assistantPublicationItems.userId, job.userId),
                ),
              )
              .for('update')
          : [];
        // Only an item that never reached sending can safely return to the queue.
        const status =
          item?.status === 'published'
            ? 'completed'
            : item && ['pending', 'failed'].includes(item.status)
              ? 'pending'
              : 'unknown';
        if (item?.status === 'sending') {
          await tx
            .update(assistantPublicationItems)
            .set({
              status: 'unknown',
              failure: sql`case when ${assistantPublicationItems.failure} = ${ACTIVATION_UNCERTAIN}
              then ${assistantPublicationItems.failure} else 'interrupted' end`,
            })
            .where(eq(assistantPublicationItems.id, item.id));
        }

        await tx
          .update(assistantJobs)
          .set({
            status,
            leaseUntil: null,
            failure: status === 'completed' ? null : 'interrupted',
            ...(status === 'pending' ? { runAt: now } : {}),
          })
          .where(eq(assistantJobs.id, job.id));
      }
      const expiredRead = and(
        eq(assistantJobs.status, 'running'),
        ne(assistantJobs.kind, 'publish'),
        expiredLease,
      );
      const exhausted = await tx
        .update(assistantJobs)
        .set({ status: 'blocked', leaseUntil: null, failure: 'interrupted' })
        .where(and(expiredRead, gte(assistantJobs.attempts, MAX_INTERRUPTED_ATTEMPTS)))
        .returning();
      // A retry is due immediately and may coexist with a periodic successor.
      await tx
        .update(assistantJobs)
        .set({ status: 'pending', leaseUntil: null, recurringCollection: false })
        .where(and(expiredRead, lt(assistantJobs.attempts, MAX_INTERRUPTED_ATTEMPTS)));

      // An exhausted collection still needs a scheduled successor.
      for (const job of exhausted) {
        if (job.kind === 'collect') {
          await scheduleNextCollection(job, tx);
        }
      }

      const [job] = await tx
        .select()
        .from(assistantJobs)
        .where(
          and(
            eq(assistantJobs.status, 'pending'),
            lte(assistantJobs.runAt, now),
            or(
              ne(assistantJobs.kind, 'collect'),
              notExists(
                tx
                  .select({ id: runningCollection.id })
                  .from(runningCollection)
                  .where(
                    and(
                      eq(runningCollection.userId, assistantJobs.userId),
                      eq(runningCollection.kind, 'collect'),
                      eq(runningCollection.status, 'running'),
                    ),
                  ),
              ),
            ),
          ),
        )
        .orderBy(asc(assistantJobs.runAt), asc(assistantJobs.id))
        .limit(1)
        .for('update', { skipLocked: true });
      if (!job) {
        return null;
      }

      if (job.kind === 'collect') {
        // Separate claim transactions can select different rows for the same account.
        const {
          rows: [lock],
        } = await tx.execute<{ acquired: boolean }>(sql`
        select pg_try_advisory_xact_lock(hashtextextended(${`assistant-collection-claim:${job.userId}`}, 0)) as acquired
      `);
        if (!lock?.acquired) {
          return null;
        }

        const [active] = await tx
          .select({ id: assistantJobs.id })
          .from(assistantJobs)
          .where(
            and(
              eq(assistantJobs.userId, job.userId),
              eq(assistantJobs.kind, 'collect'),
              eq(assistantJobs.status, 'running'),
            ),
          )
          .limit(1);
        if (active) {
          return null;
        }
      }

      const [claimed] = await tx
        .update(assistantJobs)
        .set({
          status: 'running',
          leaseUntil: reference
            ? new Date(reference.getTime() + 5 * 60_000)
            : sql`statement_timestamp() + interval '5 minutes'`,
          attempts: job.attempts + 1,
        })
        .where(eq(assistantJobs.id, job.id))
        .returning();
      return claimed ?? null;
    },
    { isolationLevel: 'read committed' },
  );
}

/** Confirming the last listing starts the observation window once, including after reconciliation. */
async function confirmPublishedItem(
  item: typeof assistantPublicationItems.$inferSelect,
  itemId: number,
) {
  await db.transaction(async (tx) => {
    await tx
      .select({ id: assistantJobs.id })
      .from(assistantJobs)
      .where(eq(assistantJobs.deduplicationKey, `publish:${item.id}`))
      .for('update');
    const [batch] = await tx
      .select()
      .from(assistantPublicationBatches)
      .where(eq(assistantPublicationBatches.id, item.batchId))
      .for('update');
    if (!batch) {
      throw new OperationBlocked('batch');
    }
    const [current] = await tx
      .select()
      .from(assistantPublicationItems)
      .where(eq(assistantPublicationItems.id, item.id))
      .for('update');
    if (!current || !['sending', 'unknown', 'published'].includes(current.status))
      throw new OperationBlocked('reconciliation');
    if (current.itemId !== null && current.itemId !== itemId) {
      throw new OperationBlocked('reconciliation');
    }

    const now = new Date();
    if (current.status !== 'published')
      await tx
        .update(assistantPublicationItems)
        .set({ status: 'published', itemId, publishedAt: now, failure: null })
        .where(eq(assistantPublicationItems.id, item.id));
    await tx
      .update(assistantJobs)
      .set({ status: 'completed', failure: null, leaseUntil: null })
      .where(eq(assistantJobs.deduplicationKey, `publish:${item.id}`));
    const [unpublished] = await tx
      .select({ id: assistantPublicationItems.id })
      .from(assistantPublicationItems)
      .where(
        and(
          eq(assistantPublicationItems.batchId, batch.id),
          ne(assistantPublicationItems.status, 'published'),
        ),
      )
      .limit(1);
    if (!unpublished && !batch.publishedAt) {
      await tx
        .update(assistantPublicationBatches)
        .set({ status: batch.kind === 'initial' ? 'observing' : 'published', publishedAt: now })
        .where(eq(assistantPublicationBatches.id, batch.id));
      if (batch.kind === 'initial')
        await tx
          .insert(assistantJobs)
          .values({
            userId: item.userId,
            kind: 'evaluate',
            deduplicationKey: `evaluate:${batch.id}:initial`,
            payload: { batchId: batch.id },
            runAt: new Date(now.getTime() + 5 * DAY_MS),
          })
          .onConflictDoNothing();
      await tx
        .insert(assistantJobs)
        .values({
          userId: item.userId,
          kind: 'collect',
          collectionAuthorizationId: current.authorizationId,
          deduplicationKey: `collect:batch:${batch.id}`,
        })
        .onConflictDoNothing();
      await tx
        .update(stores)
        .set({ phase: 6 })
        .where(and(eq(stores.userId, item.userId), eq(stores.phase, 5)));
    }
  });
}

async function publishItem(job: Job, fetcher: typeof fetch) {
  const config = await assertAssistantAccess(job.userId, 'loja-pronta');
  const publicationItemId = publicationItemIdSchema.safeParse(job.payload.itemId);
  if (!publicationItemId.success) {
    throw new OperationBlocked('item');
  }

  const [item] = await db
    .select()
    .from(assistantPublicationItems)
    .where(
      and(
        eq(assistantPublicationItems.id, publicationItemId.data),
        eq(assistantPublicationItems.userId, job.userId),
      ),
    );
  if (!item) throw new OperationBlocked('item');
  if (!canPublishSupplierOffers(job.userId, item.shopId)) {
    throw new OperationBlocked('publication-disabled');
  }

  if (item.status === 'published') return;
  if (item.status !== 'pending' && item.status !== 'failed')
    throw new OperationBlocked('reconciliation');
  const access = await readShopeeAccess(job.userId, config, fetcher);
  if (!connectionMatches(access, config, item) || access.authorizationId !== item.authorizationId) {
    throw new OperationBlocked('connection-changed');
  }
  const [catalog] = await db
    .select()
    .from(supplierCatalog)
    .where(and(eq(supplierCatalog.supplierId, item.supplierId), eq(supplierCatalog.sku, item.sku)));
  if (!catalog) throw new OperationBlocked('catalog-mapping');
  const fresh = prepareSupplierProduct(catalog.product, new Date());
  const payload = publicationPayloadSchema.parse(item.payload);
  if (
    fresh.status !== 'prepared' ||
    !('product' in fresh) ||
    !matchesSupplierOffer(payload, fresh.product)
  )
    throw new OperationBlocked('catalog-stale');
  if (!item.itemId && (await findListingsBySku(config, access, payload.item_sku, fetcher)).length)
    throw new OperationBlocked('sku-exists');
  await assertAssistantAccess(job.userId, 'loja-pronta');
  const sending = await db.transaction(async (tx) => {
    await requireAssistantJobLease(tx, job);
    const [connection] = await tx
      .select()
      .from(shopeeConnections)
      .where(shopeeConnectionFor(job.userId, shopeeApplicationId(config)))
      .for('share');
    if (
      !connection ||
      connection.revokedAt ||
      !connectionMatches(access, config, connection) ||
      connection.authorizationId !== item.authorizationId
    ) {
      throw new OperationBlocked('connection-changed');
    }

    if (!canPublishSupplierOffers(job.userId, connection.shopId)) {
      throw new OperationBlocked('publication-disabled');
    }

    // A busca de SKU pode ser longa. Reconfere o estoque imediatamente antes do envio.
    const [catalogNow] = await tx
      .select()
      .from(supplierCatalog)
      .where(
        and(eq(supplierCatalog.supplierId, item.supplierId), eq(supplierCatalog.sku, item.sku)),
      )
      .for('share');
    const prepared = prepareSupplierProduct(catalogNow?.product, new Date());
    if (
      prepared.status !== 'prepared' ||
      !('product' in prepared) ||
      !matchesSupplierOffer(payload, prepared.product)
    )
      throw new OperationBlocked('catalog-stale');
    const [changed] = await tx
      .update(assistantPublicationItems)
      .set({ status: 'sending', failure: null })
      .where(
        and(
          eq(assistantPublicationItems.id, item.id),
          inArray(assistantPublicationItems.status, ['pending', 'failed']),
        ),
      )
      .returning({ id: assistantPublicationItems.id });
    return changed;
  });
  if (!sending) throw new OperationBlocked('reconciliation');
  let activationReserved = false;
  const writeFetcher = guardShopeeWrites(
    job.userId,
    config,
    access,
    fetcher,
    async (connection, input) => {
      const [account] = await assistantAccount(connection, job.userId, 'loja-pronta');
      if (
        !account ||
        !canUseShopee(config, job.userId, account.role) ||
        !canPublishSupplierOffers(job.userId, access.shopId)
      ) {
        return false;
      }

      const currentAttempt = and(
        eq(assistantPublicationItems.id, item.id),
        eq(assistantPublicationItems.status, 'sending'),
        eq(assistantPublicationItems.authorizationId, access.authorizationId),
        exists(
          connection
            .select({ id: assistantJobs.id })
            .from(assistantJobs)
            .where(activeAssistantJobLease(job)),
        ),
      );
      if (input instanceof URL && input.pathname === '/api/v2/product/update_item') {
        const [reserved] = await connection
          .update(assistantPublicationItems)
          .set({ failure: ACTIVATION_UNCERTAIN })
          .where(currentAttempt)
          .returning({ id: assistantPublicationItems.id });
        activationReserved = Boolean(reserved);
        return activationReserved;
      }

      const [active] = await connection
        .select({ id: assistantPublicationItems.id })
        .from(assistantPublicationItems)
        .where(currentAttempt);
      return Boolean(active);
    },
  );
  let itemId = item.itemId;
  try {
    const { variations, sourceImages: _sourceImages, ...basePayload } = payload;
    itemId =
      item.itemId ??
      (
        await addShopeeItem(
          config,
          access,
          { ...basePayload, ...(variations ? { item_status: 'UNLIST' } : {}) },
          writeFetcher,
        )
      ).item_id;
    if (variations) {
      // Preserve the parent listing ID before creating variations.
      await db
        .update(assistantPublicationItems)
        .set({ itemId })
        .where(eq(assistantPublicationItems.id, item.id));
      await assertAssistantAccess(job.userId, 'loja-pronta');
      if (!(await renewAssistantJobLease(job))) throw new AssistantJobLeaseLostError();
      await publishProductVariations(config, access, itemId, variations, writeFetcher);
    }
  } catch (error) {
    const rejected = error instanceof ShopeeApiError && error.reason === 'rejected';
    const uncertain = itemId !== null || !rejected;
    await db
      .update(assistantPublicationItems)
      .set({
        status: uncertain ? 'unknown' : 'failed',
        failure:
          activationReserved && !rejected
            ? ACTIVATION_UNCERTAIN
            : error instanceof ShopeeApiError
              ? error.reason
              : 'response',
      })
      .where(
        and(
          eq(assistantPublicationItems.id, item.id),
          inArray(assistantPublicationItems.status, ['sending', 'unknown']),
        ),
      );
    throw new OperationBlocked(uncertain ? 'uncertain' : 'rejected', { cause: error });
  }
  try {
    await confirmPublishedItem(item, itemId);
  } catch (error) {
    await db
      .update(assistantPublicationItems)
      .set({
        status: 'unknown',
        failure: activationReserved ? ACTIVATION_UNCERTAIN : 'persistence',
      })
      .where(
        and(
          eq(assistantPublicationItems.id, item.id),
          eq(assistantPublicationItems.status, 'sending'),
        ),
      );
    throw new OperationBlocked('uncertain', { cause: error });
  }
}

export async function evaluatePublicationBatch(
  userId: string,
  batchId: string,
  now = new Date(),
  job?: Job,
) {
  const [batch] = await db
    .select()
    .from(assistantPublicationBatches)
    .where(
      and(
        eq(assistantPublicationBatches.id, batchId),
        eq(assistantPublicationBatches.userId, userId),
      ),
    );
  if (!batch || batch.kind !== 'initial') throw new OperationBlocked('batch');
  if (batch.status === 'evaluated') return batch.analysis;
  if (!batch.publishedAt || batchObservationState(batch.publishedAt, now).status !== 'ready')
    throw new OperationBlocked('observation');
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(shopeeConnectionFor(userId, batch.applicationId));
  if (
    !connection ||
    connection.revokedAt ||
    connection.shopId !== batch.shopId ||
    connection.applicationId !== batch.applicationId
  )
    throw new OperationBlocked('connection-changed');
  const items = await db
    .select({ itemId: assistantPublicationItems.itemId, status: assistantPublicationItems.status })
    .from(assistantPublicationItems)
    .where(eq(assistantPublicationItems.batchId, batch.id));
  const itemIds = items.flatMap(({ itemId, status }) =>
    status === 'published' && itemId !== null && Number.isSafeInteger(itemId) && itemId > 0
      ? [itemId]
      : [],
  );
  if (items.length !== INITIAL_PRODUCTS || new Set(itemIds).size !== INITIAL_PRODUCTS) {
    throw new OperationBlocked('observation');
  }

  const { rows: endpoints } = await readPublicationObservation(
    userId,
    connection,
    batch.publishedAt,
    itemIds,
    now,
  );
  const first = endpoints[0];
  let analysis: BatchAnalysis = {
    status: 'insufficient',
    message: 'Ainda não há duas coletas completas cobrindo cinco dias para os cinco produtos.',
    items: [],
    preferredCategoryId: null,
    runIds: [],
  };
  if (
    first &&
    endpoints.length === INITIAL_PRODUCTS &&
    first.elapsed_ms >= OBSERVATION_DAYS * DAY_MS
  ) {
    const observed = endpoints.map((row) => ({
      itemId: row.item_id,
      views: counterDifference(row.first_views, row.last_views),
      categoryId: row.category_id,
    }));
    if (observed.every((row) => row.views !== null && row.categoryId !== null)) {
      const best = observed.toSorted((a, b) => (b.views ?? 0) - (a.views ?? 0));
      const top = best[0]!;
      const tied = best[1]?.views === top.views;
      analysis = {
        status: 'ready',
        items: observed,
        runIds: [first.first_run_id, first.last_run_id],
        preferredCategoryId: !tied && top.views! > 0 ? top.categoryId : null,
        message:
          top.views === 0
            ? 'Os cinco produtos não receberam visualizações registradas no período. Revise a exposição antes de ampliar o catálogo.'
            : tied
              ? 'Os produtos com mais visualizações empataram. Confira os resultados antes de escolher os próximos.'
              : 'A categoria do produto com mais visualizações pode orientar a próxima seleção. Esse resultado é observado e não garante vendas.',
      };
    }
  }
  const [saved] = await db.transaction(async (tx) => {
    if (job) {
      await requireAssistantJobLease(tx, job);
    }

    const [currentConnection] = await tx
      .select({ authorizationId: shopeeConnections.authorizationId })
      .from(shopeeConnections)
      .where(
        and(
          shopeeConnectionFor(userId, batch.applicationId),
          eq(shopeeConnections.shopId, batch.shopId),
          eq(shopeeConnections.authorizationId, connection.authorizationId),
          isNull(shopeeConnections.revokedAt),
        ),
      )
      .for('share');
    if (!currentConnection) {
      throw new OperationBlocked('connection-changed');
    }

    return tx
      .update(assistantPublicationBatches)
      .set({
        analysis,
        ...(analysis.status === 'ready' ? { status: 'evaluated' as const, evaluatedAt: now } : {}),
      })
      .where(
        and(
          eq(assistantPublicationBatches.id, batch.id),
          ne(assistantPublicationBatches.status, 'evaluated'),
        ),
      )
      .returning({ analysis: assistantPublicationBatches.analysis });
  });
  if (saved) return saved.analysis;
  const [current] = await db
    .select({ analysis: assistantPublicationBatches.analysis })
    .from(assistantPublicationBatches)
    .where(eq(assistantPublicationBatches.id, batch.id));
  return current?.analysis ?? analysis;
}

async function runJobWork(
  job: Job,
  config: Awaited<ReturnType<typeof assertAssistantAccess>>,
  fetcher: typeof fetch,
): Promise<void> {
  if (job.kind === 'collect') {
    const runId = await collectStoreMetrics(
      job.userId,
      config,
      fetcher,
      job,
      job.collectionAuthorizationId ?? undefined,
    );
    await startReadyCloneExperiments(job.userId, runId, job);
    await db.transaction(async (tx) => {
      await requireAssistantJobLease(tx, job);
      const due = await tx
        .select({ id: assistantPublicationBatches.id })
        .from(assistantPublicationBatches)
        .where(
          and(
            eq(assistantPublicationBatches.userId, job.userId),
            eq(assistantPublicationBatches.status, 'observing'),
            eq(assistantPublicationBatches.kind, 'initial'),
            lte(
              assistantPublicationBatches.publishedAt,
              sql`statement_timestamp() - interval '5 days'`,
            ),
          ),
        );
      if (due.length > 0) {
        await tx
          .insert(assistantJobs)
          .values(
            due.map((batch) => ({
              userId: job.userId,
              kind: 'evaluate' as const,
              deduplicationKey: `evaluate:${batch.id}:${runId}`,
              payload: { batchId: batch.id },
            })),
          )
          .onConflictDoNothing();
      }
    });
    return;
  }
  if (job.kind === 'publish') {
    await publishItem(job, fetcher);
    return;
  }

  if (!job.payload.batchId) {
    throw new OperationBlocked('batch');
  }

  await evaluatePublicationBatch(job.userId, job.payload.batchId, new Date(), job);
}

export async function processAssistantJob(job: Job, fetcher: typeof fetch = fetch) {
  let renewal: Promise<void> | undefined;
  let lostLease = false;
  const heartbeat = setInterval(() => {
    if (renewal || lostLease) {
      return;
    }

    renewal = renewAssistantJobLease(job)
      .then((owned) => {
        lostLease = !owned;
      })
      .catch((error: unknown) => {
        console.warn('[assistant] Could not renew job lease.', {
          jobId: job.id,
          jobKind: job.kind,
          attempt: job.attempts,
          ...assistantFailureDetails(error),
        });
      })
      .finally(() => {
        renewal = undefined;
      });
  }, 30_000);
  try {
    if (!(await renewAssistantJobLease(job))) {
      return 'stale' as const;
    }

    const config = await assertAssistantAccess(
      job.userId,
      job.kind === 'collect' ? undefined : 'loja-pronta',
    );
    await runJobWork(job, config, fetcher);

    const completed = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(assistantJobs)
        .set({ status: 'completed', failure: null, leaseUntil: null })
        .where(activeAssistantJobLease(job))
        .returning({
          id: assistantJobs.id,
          kind: assistantJobs.kind,
          userId: assistantJobs.userId,
          collectionAuthorizationId: assistantJobs.collectionAuthorizationId,
        });
      if (updated?.kind === 'collect') {
        await scheduleNextCollection(updated, tx);
      }

      return updated;
    });
    if (completed) {
      return 'completed' as const;
    }

    if (job.kind === 'publish') {
      // Recording an acknowledged provider write can already have completed the job.
      const [published] = await db
        .select({ id: assistantJobs.id })
        .from(assistantJobs)
        .where(
          and(
            eq(assistantJobs.id, job.id),
            eq(assistantJobs.userId, job.userId),
            eq(assistantJobs.attempts, job.attempts),
            eq(assistantJobs.status, 'completed'),
          ),
        );
      if (published) {
        return 'completed' as const;
      }
    }

    return 'stale' as const;
  } catch (error) {
    if (error instanceof AssistantJobLeaseLostError) {
      return 'stale' as const;
    }

    const blocked = error instanceof OperationBlocked ? error : null;
    const details = assistantFailureDetails(blocked ? blocked.cause : error);
    const reason = blocked?.reason ?? details.reason;
    const outcome = await db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(assistantJobs)
        .where(
          and(
            eq(assistantJobs.id, job.id),
            eq(assistantJobs.userId, job.userId),
            eq(assistantJobs.attempts, job.attempts),
            job.kind === 'publish'
              ? inArray(assistantJobs.status, ['running', 'unknown'])
              : activeAssistantJobLease(job),
          ),
        )
        .for('update');
      if (!current) {
        return 'stale' as const;
      }

      let status = reason === 'uncertain' ? ('unknown' as const) : ('blocked' as const);
      const itemId =
        current.kind === 'publish'
          ? publicationItemIdSchema.safeParse(current.payload.itemId)
          : null;
      if (itemId?.success) {
        const [item] = await tx
          .select()
          .from(assistantPublicationItems)
          .where(
            and(
              eq(assistantPublicationItems.id, itemId.data),
              eq(assistantPublicationItems.userId, job.userId),
            ),
          )
          .for('update');
        if (item?.status === 'sending') {
          await tx
            .update(assistantPublicationItems)
            .set({
              status: 'unknown',
              failure: sql`case when ${assistantPublicationItems.failure} = ${ACTIVATION_UNCERTAIN}
                then ${assistantPublicationItems.failure} else 'interrupted' end`,
            })
            .where(eq(assistantPublicationItems.id, item.id));
        }

        if (item && ['sending', 'unknown'].includes(item.status)) {
          status = 'unknown';
        }
      }

      await tx
        .update(assistantJobs)
        .set({ status, failure: reason, leaseUntil: null })
        .where(eq(assistantJobs.id, job.id));
      if (current.kind === 'collect' && ['internal', 'unavailable', 'response'].includes(reason)) {
        await scheduleNextCollection(current, tx);
      }

      return status;
    });
    if (outcome !== 'stale') {
      const context = {
        jobId: job.id,
        jobKind: job.kind,
        attempt: job.attempts,
        status: outcome,
        ...details,
        reason,
      };
      if (details.reason === 'internal' && (!blocked || blocked.cause !== undefined)) {
        console.error('[assistant] Job ended with an internal failure.', context);
      } else {
        console.warn('[assistant] Job ended with a failure.', context);
      }
    }

    return outcome;
  } finally {
    clearInterval(heartbeat);
    await renewal;
  }
}

/** Consulta antes de repetir uma publicação que pode já ter sido aceita. */
export async function reconcilePublicationItem(
  userId: string,
  itemId: string,
  fetcher: typeof fetch = fetch,
) {
  const config = await assertAssistantAccess(userId, 'loja-pronta');
  const access = await readShopeeAccess(userId, config, fetcher);
  const [item] = await db
    .select()
    .from(assistantPublicationItems)
    .where(
      and(eq(assistantPublicationItems.id, itemId), eq(assistantPublicationItems.userId, userId)),
    );
  if (!item || item.status !== 'unknown' || !connectionMatches(access, config, item))
    throw new OperationBlocked('reconciliation');
  const matches = await findListingsBySku(config, access, item.payload.item_sku, fetcher);
  const match = matches[0];
  if (!match || matches.length !== 1 || match.item_name !== item.payload.item_name) {
    return { status: matches.length ? ('ambiguous' as const) : ('not-found' as const) };
  }

  if (item.itemId !== null && match.item_id !== item.itemId) {
    return { status: 'ambiguous' as const };
  }
  if (item.payload.variations) {
    const models = await readProductModels(config, access, match.item_id, fetcher);
    if (!modelsMatchPublication(models, item.payload.variations))
      return { status: 'ambiguous' as const };
  }
  // Finding a SKU in UNLIST or BANNED does not confirm a live listing, even without models.
  const base = await readShopeeResource(
    config,
    access,
    '/api/v2/product/get_item_base_info',
    z.object({ item_list: z.array(z.object({ item_id: z.number(), item_status: z.string() })) }),
    { item_id_list: String(match.item_id) },
    fetcher,
  );
  if (!base.item_list.some((row) => row.item_id === match.item_id && row.item_status === 'NORMAL'))
    return { status: 'ambiguous' as const };
  await confirmPublishedItem(item, match.item_id);
  return { status: 'matched' as const, itemId: match.item_id };
}

/** Resume an activation only after confirming the saved listing and its variations. */
export async function finishVariationPublication(
  userId: string,
  itemRecordId: string,
  fetcher: typeof fetch = fetch,
) {
  const config = await assertAssistantAccess(userId, 'loja-pronta');
  if (!canPublishSupplierOffers(userId)) {
    return false;
  }

  const access = await readShopeeAccess(userId, config, fetcher);
  if (!canPublishSupplierOffers(userId, access.shopId)) {
    return false;
  }

  const [item] = await db
    .select()
    .from(assistantPublicationItems)
    .where(
      and(
        eq(assistantPublicationItems.id, itemRecordId),
        eq(assistantPublicationItems.userId, userId),
      ),
    );
  if (
    !item ||
    item.status !== 'unknown' ||
    item.failure === ACTIVATION_UNCERTAIN ||
    item.authorizationId !== access.authorizationId ||
    !item.itemId ||
    !item.payload.variations ||
    !connectionMatches(access, config, item)
  )
    return false;
  const matches = await findListingsBySku(config, access, item.payload.item_sku, fetcher);
  if (
    matches.length !== 1 ||
    matches[0]?.item_id !== item.itemId ||
    matches[0].item_name !== item.payload.item_name
  )
    return false;
  const models = await readProductModels(config, access, item.itemId, fetcher);
  if (!modelsMatchPublication(models, item.payload.variations)) return false;
  let reserved = false;
  try {
    await writeShopeeResource(
      config,
      access,
      '/api/v2/product/update_item',
      { item_id: item.itemId, item_status: 'NORMAL' },
      z.object({}),
      guardShopeeWrites(userId, config, access, fetcher, async (connection) => {
        const [account] = await assistantAccount(connection, userId, 'loja-pronta');
        if (
          !account ||
          !canUseShopee(config, userId, account.role) ||
          !canPublishSupplierOffers(userId, access.shopId)
        ) {
          return false;
        }

        const [claimed] = await connection
          .update(assistantPublicationItems)
          .set({ failure: ACTIVATION_UNCERTAIN })
          .where(
            and(
              eq(assistantPublicationItems.id, item.id),
              eq(assistantPublicationItems.authorizationId, access.authorizationId),
              eq(assistantPublicationItems.status, 'unknown'),
              sql`${assistantPublicationItems.failure} is distinct from ${ACTIVATION_UNCERTAIN}`,
            ),
          )
          .returning({ id: assistantPublicationItems.id });
        reserved = Boolean(claimed);
        return reserved;
      }),
    );
  } catch (error) {
    if (reserved && error instanceof ShopeeApiError && error.reason === 'rejected') {
      await db
        .update(assistantPublicationItems)
        .set({ failure: 'rejected' })
        .where(
          and(
            eq(assistantPublicationItems.id, item.id),
            eq(assistantPublicationItems.status, 'unknown'),
            eq(assistantPublicationItems.failure, ACTIVATION_UNCERTAIN),
          ),
        );
    }

    throw error;
  }

  await confirmPublishedItem(item, item.itemId);
  return true;
}

export async function publicationOverview(userId: string) {
  const config = getShopeeConfiguration();
  if (!config) return { batches: [], items: [] };
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(shopeeConnectionFor(userId, shopeeApplicationId(config)));
  if (!connection || connection.revokedAt) return { batches: [], items: [] };
  const batches = await db
    .select()
    .from(assistantPublicationBatches)
    .where(
      and(
        eq(assistantPublicationBatches.userId, userId),
        eq(assistantPublicationBatches.shopId, connection.shopId),
        eq(assistantPublicationBatches.applicationId, connection.applicationId),
      ),
    )
    .orderBy(desc(assistantPublicationBatches.createdAt));
  const items = batches.length
    ? await db
        .select()
        .from(assistantPublicationItems)
        .where(
          inArray(
            assistantPublicationItems.batchId,
            batches.map((batch) => batch.id),
          ),
        )
    : [];
  return { batches, items };
}
