import { z } from 'zod';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { cache } from 'react';
import { and, desc, eq, exists, getTableColumns, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  shopeeCollectionRuns,
  assistantJobs,
  shopeeMetricSnapshots,
  shopeeConnections,
  user,
  studentProducts,
} from '@/server/db/schema';
import {
  canUseShopee,
  shopeeApplicationId,
  type ShopeeConfiguration,
} from '@/features/shopee/authorization';
import { readShopeeAccess, shopeeConnectionFor } from '@/features/shopee/server/connection';
import { ShopeeApiError, getShopeeConfiguration } from '@/features/shopee/server/client';
import { readShopeeResource } from '@/features/shopee/server/resources';
import { SHOPEE_LISTING_DETAIL_LIMIT } from '@/features/shopee/item-list';
import { readShopeeListingPages } from '@/features/shopee/server/listing-pages';
import { observationSeries, type MetricObservation } from '../model';
import { collectTrafficReport } from '@/features/shopee/server/traffic-report';
import { observationAuthorization } from './observation-scope';
import { assistantFailureDetails } from './job-failure';
import {
  AssistantJobLeaseLostError,
  requireAssistantJobLease,
  type AssistantJobAttempt,
} from './job-lease';

const identifier = z.number().int().positive().safe();
const count = z.number().int().nonnegative().safe().nullable().optional();
const baseResponse = z.object({
  item_list: z
    .array(
      z.object({
        item_id: identifier,
        item_name: z.string().max(500),
        category_id: identifier.optional(),
      }),
    )
    .max(SHOPEE_LISTING_DETAIL_LIMIT),
});
const extraResponse = z.object({
  item_list: z
    .array(
      z.object({
        item_id: identifier,
        views: count,
        sale: count,
        clicks: count,
        impressions: count,
      }),
    )
    .max(SHOPEE_LISTING_DETAIL_LIMIT),
});

export function assistantAccount(
  executor: Pick<typeof db, 'select'>,
  userId: string,
  product?: 'sll' | 'loja-pronta',
  now?: ReturnType<typeof sql>,
) {
  return executor
    .select({ role: user.role })
    .from(user)
    .where(
      and(
        eq(user.id, userId),
        sql`${user.banned} is not true`,
        eq(user.mustChangePassword, false),
        exists(
          executor
            .select({ product: studentProducts.product })
            .from(studentProducts)
            .where(
              and(
                eq(studentProducts.userId, user.id),
                product ? eq(studentProducts.product, product) : undefined,
                effectiveProductAccess(studentProducts.userId, studentProducts.product, now),
              ),
            ),
        ),
      ),
    );
}

export async function assertAssistantAccess(userId: string, product?: 'sll' | 'loja-pronta') {
  const [account] = await assistantAccount(db, userId, product);
  if (!account) {
    throw new ShopeeApiError('rejected');
  }

  const config = getShopeeConfiguration();
  if (!config || !canUseShopee(config, userId, account.role)) {
    throw new ShopeeApiError('configuration');
  }

  return config;
}

/** Publish a collection only after checking every listing and its current destination. */
export async function collectStoreMetrics(
  userId: string,
  config: ShopeeConfiguration,
  fetcher: typeof fetch = fetch,
  attempt?: AssistantJobAttempt,
  expectedAuthorizationId?: string,
) {
  const access = await readShopeeAccess(userId, config, fetcher, expectedAuthorizationId);
  const applicationId = shopeeApplicationId(config);
  const [run] = await db.transaction(async (tx) => {
    if (attempt) {
      await requireAssistantJobLease(tx, attempt);
      // Bind a pre-upgrade queued collection to the authorization it actually starts with.
      await tx
        .update(assistantJobs)
        .set({ collectionAuthorizationId: access.authorizationId })
        .where(
          and(eq(assistantJobs.id, attempt.id), isNull(assistantJobs.collectionAuthorizationId)),
        );
    }

    return tx
      .insert(shopeeCollectionRuns)
      .values({
        userId,
        shopId: access.shopId,
        applicationId,
        jobId: attempt?.id,
        jobAttempt: attempt?.attempts,
        authorizationId: access.authorizationId,
      })
      .returning({ id: shopeeCollectionRuns.id, startedAt: shopeeCollectionRuns.startedAt });
  });
  if (!run) {
    throw new Error('Could not create the collection run.');
  }

  try {
    const itemIds: number[] = [];
    for await (const page of readShopeeListingPages(config, access, 'NORMAL', fetcher)) {
      itemIds.push(...page);
    }

    for (let start = 0; start < itemIds.length; start += SHOPEE_LISTING_DETAIL_LIMIT) {
      const ids = itemIds.slice(start, start + SHOPEE_LISTING_DETAIL_LIMIT);
      const query = { item_id_list: ids.join(',') };
      const [base, extra] = await Promise.all([
        readShopeeResource(
          config,
          access,
          '/api/v2/product/get_item_base_info',
          baseResponse,
          query,
          fetcher,
        ),
        readShopeeResource(
          config,
          access,
          '/api/v2/product/get_item_extra_info',
          extraResponse,
          query,
          fetcher,
        ),
      ]);
      const baseById = indexListingRows(ids, base.item_list);
      const extraById = indexListingRows(ids, extra.item_list);
      const rows = ids.map((itemId) => {
        const item = baseById.get(itemId);
        if (!item) {
          throw new ShopeeApiError('response');
        }

        const counters = extraById.get(itemId);
        return {
          runId: run.id,
          itemId,
          title: item.item_name,
          categoryId: item.category_id ?? null,
          views: counters?.views ?? null,
          sales: counters?.sale ?? null,
          clicks: counters?.clicks ?? null,
          impressions: counters?.impressions ?? null,
        };
      });
      await db.transaction(async (tx) => {
        if (attempt) {
          await requireAssistantJobLease(tx, attempt);
        }

        const [running] = await tx
          .select({ id: shopeeCollectionRuns.id })
          .from(shopeeCollectionRuns)
          .where(
            and(eq(shopeeCollectionRuns.id, run.id), eq(shopeeCollectionRuns.status, 'running')),
          )
          .for('update');
        if (!running) {
          throw new AssistantJobLeaseLostError();
        }

        await tx.insert(shopeeMetricSnapshots).values(rows);
      });
    }
    let trafficReport = null;
    let trafficFailure = null;
    try {
      trafficReport = await collectTrafficReport(access.shopId, applicationId, run.startedAt);
    } catch (error) {
      trafficFailure = 'report-unavailable';
      console.warn('[assistant] Traffic report unavailable.', {
        runId: run.id,
        errorKind: error instanceof Error ? error.name : typeof error,
      });
    }

    await db.transaction(async (tx) => {
      if (attempt) {
        await requireAssistantJobLease(tx, attempt);
      }

      const [active] = await tx
        .select({ id: shopeeConnections.authorizationId })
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
      const [account] = await assistantAccount(tx, userId);
      if (!active || !account || !canUseShopee(config, userId, account.role)) {
        throw new ShopeeApiError('rejected');
      }

      const [completed] = await tx
        .update(shopeeCollectionRuns)
        .set({
          status: 'completed',
          completedAt: new Date(),
          itemCount: itemIds.length,
          trafficReport,
          trafficFailure,
        })
        .where(and(eq(shopeeCollectionRuns.id, run.id), eq(shopeeCollectionRuns.status, 'running')))
        .returning({ id: shopeeCollectionRuns.id });
      if (!completed) {
        throw new AssistantJobLeaseLostError();
      }
    });
    return run.id;
  } catch (error) {
    const failure =
      error instanceof AssistantJobLeaseLostError
        ? 'lease-lost'
        : assistantFailureDetails(error).reason;
    try {
      await db.transaction(async (tx) => {
        const [failed] = await tx
          .update(shopeeCollectionRuns)
          .set({ status: 'failed', failure, completedAt: new Date() })
          .where(
            and(eq(shopeeCollectionRuns.id, run.id), eq(shopeeCollectionRuns.status, 'running')),
          )
          .returning({ id: shopeeCollectionRuns.id });
        if (failed) {
          await tx.delete(shopeeMetricSnapshots).where(eq(shopeeMetricSnapshots.runId, run.id));
        }
      });
    } catch (cleanupError) {
      // Maintenance can discard this staged run when the database is available again.
      console.error('[assistant] Could not discard a failed collection.', {
        runId: run.id,
        failure,
        cleanup: assistantFailureDetails(cleanupError),
      });
    }

    throw error;
  }
}

function indexListingRows<T extends { item_id: number }>(requested: number[], rows: T[]) {
  const remaining = new Set(requested);
  const indexed = new Map<number, T>();
  for (const row of rows) {
    if (!remaining.delete(row.item_id)) {
      throw new ShopeeApiError('response');
    }

    indexed.set(row.item_id, row);
  }

  return indexed;
}

// The observation summary does not need the full traffic report.
const {
  trafficReport: _trafficReport,
  jobId: _jobId,
  jobAttempt: _jobAttempt,
  ...runColumns
} = getTableColumns(shopeeCollectionRuns);

/** Share the observations between the plan and advice within the same request. */
export const readStoreObservations = cache(loadStoreObservations);

async function loadStoreObservations(userId: string) {
  const config = getShopeeConfiguration();
  if (!config) return { status: 'unavailable' as const, runs: [], items: [], windows: [] };
  return db.transaction(
    async (tx) => {
      const [connection] = await tx
        .select({
          shopId: shopeeConnections.shopId,
          applicationId: shopeeConnections.applicationId,
          authorizationId: shopeeConnections.authorizationId,
          revokedAt: shopeeConnections.revokedAt,
        })
        .from(shopeeConnections)
        .where(shopeeConnectionFor(userId, shopeeApplicationId(config)));
      if (!connection || connection.revokedAt)
        return { status: 'unavailable' as const, runs: [], items: [], windows: [] };
      const shop = and(
        eq(shopeeCollectionRuns.userId, userId),
        eq(shopeeCollectionRuns.shopId, connection.shopId),
        eq(shopeeCollectionRuns.applicationId, connection.applicationId),
      );
      const scope = and(
        shop,
        observationAuthorization(tx, userId, connection),
        sql`${shopeeCollectionRuns.startedAt} <= transaction_timestamp()`,
        sql`(${shopeeCollectionRuns.completedAt} is null or ${shopeeCollectionRuns.completedAt} <= transaction_timestamp())`,
      );
      const all = await tx
        .select(runColumns)
        .from(shopeeCollectionRuns)
        .where(scope)
        .orderBy(desc(shopeeCollectionRuns.startedAt), desc(shopeeCollectionRuns.id))
        .limit(100);
      const recentCompleted = all.filter((run) => run.status === 'completed');
      const completed =
        all.length === 100 && recentCompleted.length < 2
          ? await tx
              .select(runColumns)
              .from(shopeeCollectionRuns)
              .where(and(scope, eq(shopeeCollectionRuns.status, 'completed')))
              .orderBy(desc(shopeeCollectionRuns.startedAt), desc(shopeeCollectionRuns.id))
              .limit(2)
          : recentCompleted;
      const latest = completed[0];
      if (!latest)
        return {
          status: all[0]?.status === 'failed' ? ('failure' as const) : ('pending' as const),
          runs: all,
          items: [],
          windows: [],
        };
      const earliest = completed[1];
      const runs = all.some((run) => run.id === latest.id) ? all : [...all, latest];
      const rows = await tx
        .select()
        .from(shopeeMetricSnapshots)
        .where(
          inArray(shopeeMetricSnapshots.runId, earliest ? [latest.id, earliest.id] : [latest.id]),
        );
      const values = (runId: string, time: Date): MetricObservation[] =>
        rows
          .filter((row) => row.runId === runId)
          .map((row) => ({ ...row, collectedAt: time.toISOString() }));
      const items = values(latest.id, latest.startedAt);
      const baseline = new Map(
        earliest ? values(earliest.id, earliest.startedAt).map((item) => [item.itemId, item]) : [],
      );
      const windows = items.flatMap((item) => {
        const first = baseline.get(item.itemId);
        const window = first ? observationSeries([first, item]) : null;
        return window ? [window] : [];
      });
      return {
        status:
          all[0]?.status === 'failed'
            ? ('stale' as const)
            : Date.now() - latest.startedAt.getTime() > 12 * 60 * 60 * 1000
              ? ('outdated' as const)
              : ('ready' as const),
        runs,
        items,
        windows,
        shopId: connection.shopId,
        applicationId: connection.applicationId,
        authorizationId: connection.authorizationId,
      };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}
