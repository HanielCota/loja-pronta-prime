import { isFeatureEnabled } from '@/config/feature-flags';
import { randomUUID } from 'node:crypto';
import { and, asc, eq, isNull, lt, notExists, sql, inArray, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { brandPublicationEnabled } from '@/features/brand/server/publication-settings';
import { brandFingerprint } from '@/features/brand/server/fingerprint';
import { db } from '@/server/db';
import {
  shopeeConnections,
  storeAutomationJobs,
  assistantJobs,
  storeBrand,
} from '@/server/db/schema';
import { canUseShopee, shopeeApplicationId } from '@/features/shopee/authorization';
import {
  reportedShopeePriceCents,
  shopeePriceCents,
  shopeeReportedPriceSchema,
} from '@/features/shopee/price';
import { findListingsBySku } from '@/features/shopee/server/listing-search';
import {
  currentShopeeMember,
  guardShopeeWrites,
  readShopeeAccess,
  shopeeConnectionFor,
} from '@/features/shopee/server/connection';
import {
  addShopeeItem,
  readShopeeResource,
  writeShopeeResource,
} from '@/features/shopee/server/resources';
import {
  publishProductVariations,
  readProductModels,
  modelsMatchPublication,
} from '@/features/shopee/server/variations';
import { getShopeeConfiguration, ShopeeApiError } from '@/features/shopee/server/client';
import { readStudentExperience } from '@/features/sll/server/experience';
import { assistantAccount, assertAssistantAccess } from './metrics';
import {
  brandChangeSchema,
  listingChangeSchema,
  listingCloneSchema,
  changeMatches,
} from '../store-changes';
import { shopeeIdSchema, type PublicationPayload } from '../model';
import { readCloneOffer } from './listing-clones';

type StoreChangeKind = 'brand' | 'edit' | 'clone';
type StoreDestination = { applicationId: string; shopId: number; authorizationId: string };

export async function queueStoreChange(
  userId: string,
  kind: StoreChangeKind,
  input: unknown,
  sourceFingerprint?: string,
  preparedDestination?: StoreDestination,
  sessionId?: string,
) {
  const payload =
    kind === 'brand'
      ? brandChangeSchema.parse(input)
      : kind === 'clone'
        ? listingCloneSchema.parse(input)
        : listingChangeSchema.parse(input);
  const [id] = await enqueueStoreChanges(userId, kind, [payload], {
    sourceFingerprint,
    preparedDestination,
    sessionId,
  });
  if (!id) {
    throw new Error('The store change queue did not return a job ID.');
  }

  return id;
}

export async function queueListingChanges(
  actor: { userId: string; sessionId: string },
  kind: 'edit' | 'clone',
  input: unknown[],
  destination: StoreDestination,
) {
  const payloads = z
    .array(kind === 'clone' ? listingCloneSchema : listingChangeSchema)
    .min(1)
    .max(50)
    .parse(input);
  if (new Set(payloads.map(({ item_id }) => item_id)).size !== payloads.length) {
    throw new Error('The listing selection contains a repeated item.');
  }

  return enqueueStoreChanges(actor.userId, kind, payloads, {
    preparedDestination: destination,
    sessionId: actor.sessionId,
  });
}

async function enqueueStoreChanges(
  userId: string,
  kind: StoreChangeKind,
  payloads: StorePayload[],
  {
    sourceFingerprint,
    preparedDestination,
    sessionId,
  }: {
    sourceFingerprint?: string | undefined;
    preparedDestination?: StoreDestination | undefined;
    sessionId?: string | undefined;
  },
) {
  if (kind === 'clone' && !isFeatureEnabled('SHOPEE_DUPLICATION_ENABLED'))
    throw new Error('Experimentos com novos anúncios indisponíveis.');
  const config = await assertAssistantAccess(userId, kind === 'brand' ? 'loja-pronta' : 'sll');
  if (
    kind === 'brand' ? !brandPublicationEnabled() : !isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED')
  )
    throw new Error('Alterações indisponíveis.');
  const applicationId = shopeeApplicationId(config);
  const access = preparedDestination ?? (await readShopeeAccess(userId, config));
  if (preparedDestination && preparedDestination.applicationId !== applicationId) {
    throw new ShopeeApiError('rejected');
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`store-change:${userId}`}))`);
    if (sessionId !== undefined) {
      const account = await currentShopeeMember(
        tx,
        { userId, sessionId },
        kind === 'brand' ? 'loja-pronta' : 'sll',
      );
      if (!account || !canUseShopee(config, userId, account.role)) {
        throw new ShopeeApiError('rejected');
      }
    }

    const [current] = await tx
      .select({ authorizationId: shopeeConnections.authorizationId })
      .from(shopeeConnections)
      .where(
        and(
          shopeeConnectionFor(userId, applicationId),
          eq(shopeeConnections.shopId, access.shopId),
          eq(shopeeConnections.authorizationId, access.authorizationId),
          isNull(shopeeConnections.revokedAt),
        ),
      )
      .for('share');
    if (!current) {
      throw new ShopeeApiError('rejected');
    }

    const destination = and(
      eq(storeAutomationJobs.userId, userId),
      eq(storeAutomationJobs.shopId, String(access.shopId)),
      eq(storeAutomationJobs.applicationId, applicationId),
      eq(storeAutomationJobs.kind, kind),
    );
    if (kind === 'brand' && sourceFingerprint) {
      const [brand] = await tx
        .select()
        .from(storeBrand)
        .where(eq(storeBrand.userId, userId))
        .for('share');
      if (
        !brand?.completedAt ||
        brand.publicationFingerprint !== sourceFingerprint ||
        brandFingerprint(brand) !== sourceFingerprint
      )
        throw new Error('Marca alterada.');
      const [previous] = await tx
        .select({ id: storeAutomationJobs.id })
        .from(storeAutomationJobs)
        .where(
          and(
            destination,
            eq(storeAutomationJobs.sourceFingerprint, sourceFingerprint),
            reusableBrandJob(access.authorizationId),
          ),
        );
      if (previous) {
        return [previous.id];
      }

      const [unresolved] = await tx
        .select({ id: storeAutomationJobs.id })
        .from(storeAutomationJobs)
        .where(
          and(destination, inArray(storeAutomationJobs.status, ['pending', 'running', 'unknown'])),
        );
      if (unresolved) {
        throw new Error('Confira o envio anterior.');
      }
    }

    const matches = await tx.execute<{ id: string | null }>(sql`
      select queued.id
      from jsonb_array_elements(${JSON.stringify(payloads)}::jsonb)
        with ordinality as requested(payload, position)
      left join lateral (
        select ${storeAutomationJobs.id}
        from ${storeAutomationJobs}
        where ${destination}
          and ${
            kind === 'clone'
              ? sql`(${storeAutomationJobs.status} <> 'blocked' or ${storeAutomationJobs.authorizationId} = ${access.authorizationId})
              and ${storeAutomationJobs.payload}->'template'->>'item_sku' = requested.payload->'template'->>'item_sku'`
              : sql`${storeAutomationJobs.status} in ('pending', 'running', 'unknown')
              and ${storeAutomationJobs.payload} = requested.payload`
          }
        order by ${storeAutomationJobs.createdAt}, ${storeAutomationJobs.id}
        limit 1
      ) queued on true
      order by requested.position
    `);
    const rows: (Omit<typeof storeAutomationJobs.$inferInsert, 'createdAt'> & {
      createdAt: ReturnType<typeof sql>;
    })[] = [];
    const jobIds = payloads.map((payload, position) => {
      const existingId = matches.rows[position]?.id;
      if (existingId) {
        return existingId;
      }

      const id = randomUUID();
      rows.push({
        id,
        userId,
        shopId: String(access.shopId),
        applicationId,
        authorizationId: access.authorizationId,
        kind,
        payload,
        sourceFingerprint,
        createdAt: sql`statement_timestamp() + ${position}::integer * interval '1 microsecond'`,
      });
      return id;
    });
    if (rows.length) {
      await tx.insert(storeAutomationJobs).values(rows);
    }

    return jobIds;
  });
}

/** Preserve completed and uncertain jobs while allowing a new authorization to replace a blocked job. */
export function reusableBrandJob(
  authorizationId: string | typeof shopeeConnections.authorizationId,
) {
  return or(
    sql`${storeAutomationJobs.status} <> 'blocked'`,
    eq(storeAutomationJobs.authorizationId, authorizationId),
  );
}

export async function retryStoreBrand(userId: string, id: string, sessionId?: string) {
  const config = await assertAssistantAccess(userId, 'loja-pronta');
  const applicationId = shopeeApplicationId(config);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`store-change:${userId}`}))`);
    if (sessionId !== undefined) {
      const account = await currentShopeeMember(tx, { userId, sessionId }, 'loja-pronta');
      if (!account || !canUseShopee(config, userId, account.role)) {
        return false;
      }
    }

    const [active] = await tx
      .select({
        shopId: shopeeConnections.shopId,
        authorizationId: shopeeConnections.authorizationId,
      })
      .from(shopeeConnections)
      .where(and(shopeeConnectionFor(userId, applicationId), isNull(shopeeConnections.revokedAt)))
      .for('share');
    const [brand] = await tx
      .select()
      .from(storeBrand)
      .where(eq(storeBrand.userId, userId))
      .for('share');
    if (
      !active ||
      !brandPublicationEnabled() ||
      !brand?.completedAt ||
      !brand.publicationFingerprint ||
      brand.publicationFingerprint !== brandFingerprint(brand)
    ) {
      return false;
    }

    const destination = and(
      eq(storeAutomationJobs.userId, userId),
      eq(storeAutomationJobs.kind, 'brand'),
      eq(storeAutomationJobs.shopId, String(active.shopId)),
      eq(storeAutomationJobs.applicationId, applicationId),
    );
    const [conflict] = await tx
      .select({ id: storeAutomationJobs.id })
      .from(storeAutomationJobs)
      .where(
        and(
          destination,
          or(
            inArray(storeAutomationJobs.status, ['pending', 'running', 'unknown']),
            and(
              eq(storeAutomationJobs.sourceFingerprint, brand.publicationFingerprint),
              eq(storeAutomationJobs.status, 'completed'),
            ),
          ),
        ),
      );
    if (conflict) {
      return false;
    }

    const [retried] = await tx
      .update(storeAutomationJobs)
      .set({ status: 'pending', failure: null, leaseId: null, leaseUntil: null })
      .where(
        and(
          destination,
          eq(storeAutomationJobs.id, id),
          eq(storeAutomationJobs.authorizationId, active.authorizationId),
          eq(storeAutomationJobs.status, 'blocked'),
          eq(storeAutomationJobs.sourceFingerprint, brand.publicationFingerprint),
        ),
      )
      .returning({ id: storeAutomationJobs.id });
    return Boolean(retried);
  });
}

export async function retryStoreListing(userId: string, id: string, sessionId: string) {
  const config = getShopeeConfiguration();
  if (!config || !isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED')) {
    return false;
  }

  const applicationId = shopeeApplicationId(config);
  return db.transaction(async (tx) => {
    const account = await currentShopeeMember(tx, { userId, sessionId }, 'sll');
    if (!account || !canUseShopee(config, userId, account.role)) {
      return false;
    }

    const [active] = await tx
      .select({
        shopId: shopeeConnections.shopId,
        authorizationId: shopeeConnections.authorizationId,
      })
      .from(shopeeConnections)
      .where(and(shopeeConnectionFor(userId, applicationId), isNull(shopeeConnections.revokedAt)))
      .for('share');
    if (!active) {
      return false;
    }

    const [retried] = await tx
      .update(storeAutomationJobs)
      .set({ status: 'pending', failure: null, leaseId: null, leaseUntil: null })
      .where(
        and(
          eq(storeAutomationJobs.id, id),
          eq(storeAutomationJobs.userId, userId),
          eq(storeAutomationJobs.shopId, String(active.shopId)),
          eq(storeAutomationJobs.applicationId, applicationId),
          eq(storeAutomationJobs.authorizationId, active.authorizationId),
          isFeatureEnabled('SHOPEE_DUPLICATION_ENABLED')
            ? inArray(storeAutomationJobs.kind, ['edit', 'clone'])
            : eq(storeAutomationJobs.kind, 'edit'),
          eq(storeAutomationJobs.status, 'blocked'),
          isNull(storeAutomationJobs.result),
        ),
      )
      .returning({ id: storeAutomationJobs.id });
    return Boolean(retried);
  });
}

type ShopeeConfig = Awaited<ReturnType<typeof assertAssistantAccess>>;
type ShopeeAccess = Awaited<ReturnType<typeof readShopeeAccess>>;
type StoreJob = typeof storeAutomationJobs.$inferSelect;
type StoreJobAttempt = StoreJob & { leaseId: string };
type StorePayload =
  | z.infer<typeof brandChangeSchema>
  | z.infer<typeof listingCloneSchema>
  | z.infer<typeof listingChangeSchema>;

const DISPATCH_UNCERTAIN = 'dispatch-uncertain';
const ACTIVATION_UNCERTAIN = 'activation-uncertain';
const nextLease = sql`clock_timestamp() + interval '5 minutes'`;

function activeStoreAttempt({ id, leaseId }: Pick<StoreJobAttempt, 'id' | 'leaseId'>) {
  // Check time after acquiring the row lock, including when the statement waited for it.
  return and(
    eq(storeAutomationJobs.id, id),
    sql`exists (
      with locked_attempt as materialized (
        select lease_until from ${storeAutomationJobs}
        where id = ${id} and status = 'running' and lease_id = ${leaseId}
        for update
      )
      select 1 from locked_attempt where lease_until > clock_timestamp()
    )`,
  );
}

const singleListingResponse = z.object({
  item_list: z.array(z.looseObject({ item_id: shopeeIdSchema })).max(1),
});
const cloneReadback = z.object({
  item_sku: z.string(),
  item_name: z.string(),
  category_id: shopeeIdSchema,
  item_status: z.string(),
  has_model: z.boolean(),
  price_info: z.array(shopeeReportedPriceSchema).optional(),
  stock_info_v2: z
    .object({ summary_info: z.object({ total_available_stock: z.number().int().nonnegative() }) })
    .optional(),
});

async function readCurrentListing(
  config: ShopeeConfig,
  access: ShopeeAccess,
  itemId: number,
  fetcher: typeof fetch,
) {
  const result = await readShopeeResource(
    config,
    access,
    '/api/v2/product/get_item_base_info',
    singleListingResponse,
    { item_id_list: String(itemId) },
    fetcher,
  );
  const [item] = result.item_list;
  if (item && item.item_id !== itemId) {
    throw new ShopeeApiError('response');
  }

  return item;
}

async function readMatchingClone(
  config: ShopeeConfig,
  access: ShopeeAccess,
  itemId: number,
  desired: PublicationPayload,
  status: 'UNLIST' | 'NORMAL',
  fetcher: typeof fetch,
) {
  const parsed = cloneReadback.safeParse(await readCurrentListing(config, access, itemId, fetcher));
  if (!parsed.success) {
    return undefined;
  }

  const item = parsed.data;
  if (
    item.item_sku !== desired.item_sku ||
    item.item_name !== desired.item_name ||
    item.category_id !== desired.category_id ||
    item.item_status !== status
  ) {
    return undefined;
  }

  return item;
}

async function cloneMatches(
  config: ShopeeConfig,
  access: ShopeeAccess,
  itemId: number,
  desired: PublicationPayload,
  status: 'UNLIST' | 'NORMAL',
  fetcher: typeof fetch,
) {
  const item = await readMatchingClone(config, access, itemId, desired, status, fetcher);
  if (!item || item.has_model !== Boolean(desired.variations)) {
    return false;
  }

  if (desired.variations) {
    const models = await readProductModels(config, access, itemId, fetcher);
    return modelsMatchPublication(models, desired.variations);
  }

  const price = reportedShopeePriceCents(item.price_info);
  return (
    price !== null &&
    price === shopeePriceCents(desired.original_price) &&
    item.stock_info_v2?.summary_info.total_available_stock === desired.normal_stock
  );
}

async function findCloneItemId(
  config: ShopeeConfig,
  access: ShopeeAccess,
  job: StoreJob,
  requested: z.infer<typeof listingCloneSchema>,
  status: 'UNLIST' | 'NORMAL',
  fetcher: typeof fetch,
) {
  let itemId = job.result?.itemId;
  if (itemId === undefined) {
    const matches = await findListingsBySku(
      config,
      access,
      requested.template.item_sku,
      fetcher,
      status === 'NORMAL' ? ['NORMAL'] : undefined,
    );
    if (matches.length !== 1) {
      return undefined;
    }

    itemId = matches[0]?.item_id;
  }

  return itemId === requested.item_id ? undefined : itemId;
}

// Save the current listing and validate its offer and destination category before writing.
async function readListingBaseline(
  config: ShopeeConfig,
  access: ShopeeAccess,
  job: StoreJob,
  payload: StorePayload,
  fetcher: typeof fetch,
): Promise<Record<string, unknown>> {
  let found: Record<string, unknown>;
  let desired: Record<string, unknown> = payload;
  if (job.kind === 'clone') {
    const requested = listingCloneSchema.parse(payload);
    const offer = await readCloneOffer(config, access, job.userId, requested.item_id, fetcher);
    if (offer.fingerprint !== requested.sourceFingerprint) {
      throw new Error('The source offer changed.');
    }

    found = offer.source;
    desired = requested.template;
  } else {
    const itemId = listingChangeSchema.parse(payload).item_id;
    const listing = await readCurrentListing(config, access, itemId, fetcher);
    if (!listing) {
      throw new Error('The listing is unavailable in this shop.');
    }

    found = listing;
  }

  if (!('category_id' in desired) || desired.category_id === found.category_id) {
    return found;
  }

  const categories = await readShopeeResource(
    config,
    access,
    '/api/v2/product/get_category',
    z.object({
      category_list: z.array(z.object({ category_id: z.number(), has_children: z.boolean() })),
    }),
    { language: 'pt-br' },
    fetcher,
  );
  if (
    !categories.category_list.some(
      (row) => row.category_id === desired.category_id && !row.has_children,
    )
  )
    throw new Error('Categoria indisponível.');
  const attributes = await readShopeeResource(
    config,
    access,
    '/api/v2/product/get_attributes',
    z.object({
      attribute_list: z.array(z.object({ attribute_id: z.number(), is_mandatory: z.boolean() })),
    }),
    { category_id: String(desired.category_id), language: 'pt-br' },
    fetcher,
  );
  const supplied =
    z
      .object({ attribute_list: z.array(z.object({ attribute_id: z.number() })).optional() })
      .parse(desired).attribute_list ?? [];
  if (
    attributes.attribute_list.some(
      (row) =>
        row.is_mandatory && !supplied.some((value) => value.attribute_id === row.attribute_id),
    )
  )
    throw new Error('A categoria exige novos atributos.');
  return found;
}

// A clone creates a listing and its variations. Brand and listing edits update existing records.
async function sendStoreChange(
  config: ShopeeConfig,
  access: ShopeeAccess,
  job: StoreJobAttempt,
  payload: StorePayload,
  fetcher: typeof fetch,
) {
  if (job.kind !== 'clone') {
    await writeShopeeResource(
      config,
      access,
      job.kind === 'brand' ? '/api/v2/shop/update_profile' : '/api/v2/product/update_item',
      payload,
      z.object({}),
      fetcher,
    );
    return;
  }
  const requested = listingCloneSchema.parse(payload);
  const { variations, sourceImages: _sourceImages, ...body } = requested.template;
  const created = job.result
    ? { item_id: job.result.itemId }
    : await addShopeeItem(
        config,
        access,
        { ...body, ...(variations ? { item_status: 'UNLIST' } : {}) },
        fetcher,
      );
  if (created.item_id === requested.item_id) {
    throw new ShopeeApiError('response');
  }

  const [recorded] = await db
    .update(storeAutomationJobs)
    .set({ result: { itemId: created.item_id }, leaseUntil: nextLease })
    .where(activeStoreAttempt(job))
    .returning({ id: storeAutomationJobs.id });
  if (!recorded) {
    throw new Error('The store change lease expired before recording the listing.');
  }

  try {
    if (variations) {
      if (
        !(await readMatchingClone(
          config,
          access,
          created.item_id,
          requested.template,
          'UNLIST',
          fetcher,
        ))
      ) {
        throw new ShopeeApiError('response');
      }

      await publishProductVariations(config, access, created.item_id, variations, fetcher);
    }

    if (
      !(await cloneMatches(config, access, created.item_id, requested.template, 'NORMAL', fetcher))
    ) {
      throw new ShopeeApiError('response');
    }
  } catch (error) {
    // Creation was acknowledged. Subsequent refusals still require reconciliation.
    if (error instanceof ShopeeApiError && error.reason === 'rejected') {
      throw new ShopeeApiError('response');
    }

    throw error;
  }
}

type StoreConfirmation = {
  config: ShopeeConfig;
  access: ShopeeAccess;
  sessionId?: string | undefined;
};

async function completeStoreChange(
  job: StoreJob,
  confirmation: StoreConfirmation,
  leaseId: string | null,
  itemId?: number,
) {
  const { config, access, sessionId } = confirmation;
  const product = job.kind === 'brand' ? 'loja-pronta' : 'sll';
  return db.transaction(async (tx) => {
    const account =
      sessionId === undefined
        ? (await assistantAccount(tx, job.userId, product, sql`clock_timestamp()`).for('share'))[0]
        : await currentShopeeMember(tx, { userId: job.userId, sessionId }, product, {
            allowStaffVisit: true,
          });
    if (
      !account ||
      !canUseShopee(config, job.userId, account.role) ||
      (sessionId === undefined &&
        product === 'sll' &&
        !(await readStudentExperience(job.userId, tx)).allowed.includes('pri'))
    ) {
      return false;
    }

    const [connection] = await tx
      .select({ id: shopeeConnections.authorizationId })
      .from(shopeeConnections)
      .where(
        and(
          shopeeConnectionFor(job.userId, job.applicationId),
          eq(shopeeConnections.shopId, access.shopId),
          eq(shopeeConnections.authorizationId, access.authorizationId),
          isNull(shopeeConnections.revokedAt),
        ),
      )
      .for('share');
    if (!connection) {
      return false;
    }

    const [completed] = await tx
      .update(storeAutomationJobs)
      .set({
        status: 'completed',
        completedAt: sql`statement_timestamp()`,
        failure: null,
        leaseId: null,
        leaseUntil: null,
        ...(itemId === undefined ? {} : { result: { itemId } }),
      })
      .where(
        leaseId
          ? activeStoreAttempt({ id: job.id, leaseId })
          : and(eq(storeAutomationJobs.id, job.id), eq(storeAutomationJobs.status, 'unknown')),
      )
      .returning({ id: storeAutomationJobs.id });
    if (!completed) {
      return false;
    }

    if (job.kind === 'clone' && job.authorizationId === access.authorizationId) {
      await tx
        .insert(assistantJobs)
        .values({
          userId: job.userId,
          kind: 'collect',
          collectionAuthorizationId: job.authorizationId,
          deduplicationKey: `collect:clone:${job.id}`,
        })
        .onConflictDoNothing();
    }

    return true;
  });
}

/** Run one queued mutation. Uncertain writes are reconciled with read-back. */
export async function processStoreChange(fetcher: typeof fetch = fetch) {
  const earlier = alias(storeAutomationJobs, 'earlier_store_job');
  const job = await db.transaction(async (tx) => {
    const interrupted = tx
      .select({ id: storeAutomationJobs.id })
      .from(storeAutomationJobs)
      .where(
        and(
          eq(storeAutomationJobs.status, 'running'),
          or(
            isNull(storeAutomationJobs.leaseUntil),
            sql`${storeAutomationJobs.leaseUntil} <= clock_timestamp()`,
          ),
        ),
      )
      .orderBy(asc(storeAutomationJobs.createdAt), asc(storeAutomationJobs.id))
      .limit(100)
      .for('update', { skipLocked: true });
    // Older workers have no lease ID or durable dispatch marker. Treat their writes as uncertain.
    const uncertain = sql`${storeAutomationJobs.leaseId} is null
      or ${storeAutomationJobs.result} is not null
      or ${storeAutomationJobs.failure} in (${DISPATCH_UNCERTAIN}, ${ACTIVATION_UNCERTAIN})`;
    await tx
      .update(storeAutomationJobs)
      .set({
        status: sql`case when ${uncertain} then 'unknown' else 'blocked' end`,
        failure: sql`case when ${storeAutomationJobs.failure} = ${ACTIVATION_UNCERTAIN}
          then ${storeAutomationJobs.failure}
          when ${uncertain} then 'interrupted' else 'interrupted-before-send' end`,
        leaseId: null,
        leaseUntil: null,
      })
      .where(inArray(storeAutomationJobs.id, interrupted));
    const [next] = await tx
      .select()
      .from(storeAutomationJobs)
      .where(
        and(
          eq(storeAutomationJobs.status, 'pending'),
          notExists(
            tx
              .select({ id: earlier.id })
              .from(earlier)
              .where(
                and(
                  eq(earlier.userId, storeAutomationJobs.userId),
                  eq(earlier.kind, storeAutomationJobs.kind),
                  eq(earlier.shopId, storeAutomationJobs.shopId),
                  eq(earlier.applicationId, storeAutomationJobs.applicationId),
                  or(
                    eq(earlier.status, 'running'),
                    and(
                      eq(earlier.status, 'pending'),
                      or(
                        lt(earlier.createdAt, storeAutomationJobs.createdAt),
                        and(
                          eq(earlier.createdAt, storeAutomationJobs.createdAt),
                          lt(earlier.id, storeAutomationJobs.id),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ),
        ),
      )
      .orderBy(asc(storeAutomationJobs.createdAt), asc(storeAutomationJobs.id))
      .limit(1)
      .for('update', { skipLocked: true });
    if (!next) {
      return null;
    }

    const leaseId = randomUUID();
    const [claimed] = await tx
      .update(storeAutomationJobs)
      .set({ status: 'running', leaseId, leaseUntil: nextLease, failure: null })
      .where(eq(storeAutomationJobs.id, next.id))
      .returning({ id: storeAutomationJobs.id });
    return claimed ? { ...next, leaseId } : null;
  });
  if (!job) {
    return false;
  }

  let dispatched = false;
  let writeAcknowledged = false;
  try {
    if (!job.authorizationId) {
      throw new ShopeeApiError('rejected');
    }

    const config = await assertAssistantAccess(
      job.userId,
      job.kind === 'brand' ? 'loja-pronta' : 'sll',
    );
    const access = await readShopeeAccess(job.userId, config, fetcher, job.authorizationId);
    if (
      String(access.shopId) !== job.shopId ||
      shopeeApplicationId(config) !== job.applicationId ||
      access.authorizationId !== job.authorizationId ||
      (job.kind === 'brand'
        ? !brandPublicationEnabled()
        : !isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED'))
    )
      throw new Error('Conexão alterada.');
    const payload =
      job.kind === 'brand'
        ? brandChangeSchema.parse(job.payload)
        : job.kind === 'clone'
          ? listingCloneSchema.parse(job.payload)
          : listingChangeSchema.parse(job.payload);
    if (job.kind === 'clone' && !isFeatureEnabled('SHOPEE_DUPLICATION_ENABLED'))
      throw new Error('Experimentos indisponíveis.');
    const baseline: Record<string, unknown> =
      job.kind === 'brand'
        ? await readShopeeResource(
            config,
            access,
            '/api/v2/shop/get_profile',
            z.record(z.string(), z.unknown()),
            {},
            fetcher,
          )
        : await readListingBaseline(config, access, job, payload, fetcher);
    const permitted = await db.transaction(async (tx) => {
      const [connection] = await tx
        .select()
        .from(shopeeConnections)
        .where(shopeeConnectionFor(job.userId, job.applicationId))
        .for('share');
      if (
        !connection ||
        connection.revokedAt ||
        String(connection.shopId) !== job.shopId ||
        connection.applicationId !== job.applicationId ||
        connection.authorizationId !== access.authorizationId ||
        (job.kind === 'brand'
          ? !brandPublicationEnabled()
          : !isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED')) ||
        (job.kind === 'clone' && !isFeatureEnabled('SHOPEE_DUPLICATION_ENABLED'))
      ) {
        return false;
      }

      if (job.kind === 'brand' && job.sourceFingerprint) {
        const [brand] = await tx
          .select()
          .from(storeBrand)
          .where(eq(storeBrand.userId, job.userId))
          .for('share');
        if (
          !brand?.completedAt ||
          brand.publicationFingerprint !== job.sourceFingerprint ||
          brandFingerprint(brand) !== job.sourceFingerprint
        ) {
          return false;
        }
      }

      const [owned] = await tx
        .update(storeAutomationJobs)
        .set({ baseline, leaseUntil: nextLease })
        .where(activeStoreAttempt(job))
        .returning({ id: storeAutomationJobs.id });
      return Boolean(owned);
    });
    if (!permitted) {
      await db
        .update(storeAutomationJobs)
        .set({ status: 'blocked', failure: 'connection-changed', leaseId: null, leaseUntil: null })
        .where(activeStoreAttempt(job));
      return true;
    }
    const send = guardShopeeWrites(
      job.userId,
      config,
      access,
      ((input, init) => {
        if (init?.method === 'POST') {
          dispatched = true;
        }

        return fetcher(input, init);
      }) as typeof fetch,
      async (connection, input) => {
        dispatched = false;
        const [account] = await assistantAccount(
          connection,
          job.userId,
          job.kind === 'brand' ? 'loja-pronta' : 'sll',
        );
        if (
          !account ||
          !canUseShopee(config, job.userId, account.role) ||
          (job.kind !== 'brand' &&
            !(await readStudentExperience(job.userId, connection)).allowed.includes('pri'))
        ) {
          return false;
        }

        if (
          job.kind === 'brand'
            ? !brandPublicationEnabled()
            : !isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED')
        ) {
          return false;
        }

        if (job.kind === 'clone' && !isFeatureEnabled('SHOPEE_DUPLICATION_ENABLED')) {
          return false;
        }

        if (job.kind === 'brand' && job.sourceFingerprint) {
          const [brand] = await connection
            .select()
            .from(storeBrand)
            .where(eq(storeBrand.userId, job.userId));
          if (
            !brand ||
            !brand.completedAt ||
            brand.publicationFingerprint !== job.sourceFingerprint ||
            brandFingerprint(brand) !== job.sourceFingerprint
          ) {
            return false;
          }
        }

        const activatingClone =
          job.kind === 'clone' &&
          input instanceof URL &&
          input.pathname === '/api/v2/product/update_item';
        const [owned] = await connection
          .update(storeAutomationJobs)
          .set({
            failure: activatingClone ? ACTIVATION_UNCERTAIN : DISPATCH_UNCERTAIN,
            leaseUntil: nextLease,
          })
          .where(activeStoreAttempt(job))
          .returning({ id: storeAutomationJobs.id });
        return Boolean(owned);
      },
    );
    await sendStoreChange(config, access, job, payload, send);
    writeAcknowledged = true;
    if (job.kind === 'brand') {
      const profile = await readShopeeResource(
        config,
        access,
        '/api/v2/shop/get_profile',
        z.record(z.string(), z.unknown()),
        {},
        fetcher,
      );
      if (!changeMatches(profile, payload)) {
        throw new ShopeeApiError('response');
      }
    } else if (job.kind === 'edit') {
      const itemId = listingChangeSchema.parse(payload).item_id;
      const current = await readCurrentListing(config, access, itemId, fetcher);
      if (!current || !changeMatches(current, payload)) {
        throw new ShopeeApiError('response');
      }
    }

    const confirmed = await completeStoreChange(job, { config, access }, job.leaseId);
    if (!confirmed) {
      throw new ShopeeApiError('response');
    }
  } catch (error) {
    const rejected = error instanceof ShopeeApiError && error.reason === 'rejected';
    const definiteRejection = dispatched && rejected && !writeAcknowledged;
    const uncertain = sql`${writeAcknowledged}
      or ${storeAutomationJobs.result} is not null
      or ${storeAutomationJobs.failure} = ${ACTIVATION_UNCERTAIN}
      or (${storeAutomationJobs.failure} = ${DISPATCH_UNCERTAIN} and not ${definiteRejection})`;
    const [stopped] = await db
      .update(storeAutomationJobs)
      .set({
        status: sql`case when ${uncertain} then 'unknown' else 'blocked' end`,
        failure: sql`case when ${storeAutomationJobs.failure} = ${ACTIVATION_UNCERTAIN}
          then ${storeAutomationJobs.failure}
          when ${uncertain} then 'uncertain' else 'unavailable' end`,
        leaseId: null,
        leaseUntil: null,
      })
      .where(activeStoreAttempt(job))
      .returning({ status: storeAutomationJobs.status });
    if (!rejected) {
      console.error('[store-change] Publication did not complete.', {
        jobId: job.id,
        kind: job.kind,
        status: stopped?.status,
        errorKind: error instanceof Error ? error.name : typeof error,
      });
    }
  }
  return true;
}

export async function reconcileStoreChange(
  userId: string,
  id: string,
  fetcher: typeof fetch = fetch,
  sessionId?: string,
  expectedKind?: 'brand' | 'listing',
) {
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(
      and(
        eq(storeAutomationJobs.userId, userId),
        eq(storeAutomationJobs.id, id),
        eq(storeAutomationJobs.status, 'unknown'),
        expectedKind === 'brand'
          ? eq(storeAutomationJobs.kind, 'brand')
          : expectedKind === 'listing'
            ? inArray(storeAutomationJobs.kind, ['edit', 'clone'])
            : undefined,
      ),
    );
  if (!job) {
    return false;
  }

  const config = await assertAssistantAccess(userId, job.kind === 'brand' ? 'loja-pronta' : 'sll');
  if (shopeeApplicationId(config) !== job.applicationId) {
    return false;
  }

  const access = await readShopeeAccess(userId, config, fetcher);
  if (String(access.shopId) !== job.shopId) {
    return false;
  }

  if (job.kind === 'clone') {
    const requested = listingCloneSchema.parse(job.payload);
    const itemId = await findCloneItemId(config, access, job, requested, 'NORMAL', fetcher);
    if (
      itemId === undefined ||
      !(await cloneMatches(config, access, itemId, requested.template, 'NORMAL', fetcher))
    ) {
      return false;
    }

    return completeStoreChange(job, { config, access, sessionId }, null, itemId);
  }
  const current: Record<string, unknown> =
    job.kind === 'brand'
      ? await readShopeeResource(
          config,
          access,
          '/api/v2/shop/get_profile',
          z.record(z.string(), z.unknown()),
          {},
          fetcher,
        )
      : ((await readCurrentListing(
          config,
          access,
          listingChangeSchema.parse(job.payload).item_id,
          fetcher,
        )) ?? {});
  if (!changeMatches(current, job.payload)) {
    return false;
  }

  return completeStoreChange(job, { config, access, sessionId }, null);
}

/** Only activate a listing whose existing variations match the approved models. */
export async function finishClonedVariations(
  userId: string,
  id: string,
  fetcher: typeof fetch = fetch,
  sessionId?: string,
) {
  const [job] = await db
    .select()
    .from(storeAutomationJobs)
    .where(
      and(
        eq(storeAutomationJobs.id, id),
        eq(storeAutomationJobs.userId, userId),
        eq(storeAutomationJobs.kind, 'clone'),
        eq(storeAutomationJobs.status, 'unknown'),
      ),
    );
  if (
    !job ||
    job.failure === ACTIVATION_UNCERTAIN ||
    !isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED') ||
    !isFeatureEnabled('SHOPEE_DUPLICATION_ENABLED')
  )
    return false;
  const config = await assertAssistantAccess(userId, 'sll');
  if (!job.authorizationId || shopeeApplicationId(config) !== job.applicationId) {
    return false;
  }

  const access = await readShopeeAccess(userId, config, fetcher, job.authorizationId);
  if (
    String(access.shopId) !== job.shopId ||
    shopeeApplicationId(config) !== job.applicationId ||
    access.authorizationId !== job.authorizationId
  )
    return false;
  const requested = listingCloneSchema.parse(job.payload);
  const desired = requested.template;
  if (!desired.variations) {
    return false;
  }

  const itemId = await findCloneItemId(config, access, job, requested, 'UNLIST', fetcher);
  if (
    itemId === undefined ||
    !(await cloneMatches(config, access, itemId, desired, 'UNLIST', fetcher))
  ) {
    return false;
  }

  let reserved = false;
  try {
    await writeShopeeResource(
      config,
      access,
      '/api/v2/product/update_item',
      { item_id: itemId, item_status: 'NORMAL' },
      z.object({}),
      guardShopeeWrites(userId, config, access, fetcher, (connection) =>
        connection.transaction(async (tx) => {
          const account =
            sessionId === undefined
              ? (await assistantAccount(tx, userId, 'sll', sql`clock_timestamp()`).for('share'))[0]
              : await currentShopeeMember(tx, { userId, sessionId }, 'sll');
          if (
            !account ||
            !canUseShopee(config, userId, account.role) ||
            !isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED') ||
            !isFeatureEnabled('SHOPEE_DUPLICATION_ENABLED')
          ) {
            return false;
          }

          // Persist the reservation before sending so a crash leaves a read-only recovery path.
          const [claimed] = await tx
            .update(storeAutomationJobs)
            .set({ failure: ACTIVATION_UNCERTAIN, result: { itemId } })
            .where(
              and(
                eq(storeAutomationJobs.id, id),
                eq(storeAutomationJobs.status, 'unknown'),
                eq(storeAutomationJobs.authorizationId, access.authorizationId),
                sql`(${storeAutomationJobs.result} is null or ${storeAutomationJobs.result}->>'itemId' = ${String(itemId)})`,
                sql`${storeAutomationJobs.failure} is distinct from ${ACTIVATION_UNCERTAIN}`,
              ),
            )
            .returning({ id: storeAutomationJobs.id });
          reserved = Boolean(claimed);
          return reserved;
        }),
      ),
    );
  } catch (error) {
    if (reserved && error instanceof ShopeeApiError && error.reason === 'rejected') {
      await db
        .update(storeAutomationJobs)
        .set({ failure: 'uncertain' })
        .where(
          and(
            eq(storeAutomationJobs.id, id),
            eq(storeAutomationJobs.status, 'unknown'),
            eq(storeAutomationJobs.failure, ACTIVATION_UNCERTAIN),
          ),
        );
    }

    throw error;
  }

  if (!(await cloneMatches(config, access, itemId, desired, 'NORMAL', fetcher))) {
    return false;
  }

  return completeStoreChange(job, { config, access, sessionId }, null, itemId);
}
