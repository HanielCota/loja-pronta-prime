import { and, eq, isNull, lte, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  assistantCategoryExperiments,
  shopeeCollectionRuns,
  shopeeConnections,
  shopeeMetricSnapshots,
  storeAutomationJobs,
} from '@/server/db/schema';
import { canUseShopee, shopeeApplicationId } from '@/features/shopee/authorization';
import { getShopeeConfiguration } from '@/features/shopee/server/client';
import { shopeeConnectionFor } from '@/features/shopee/server/connection';
import { shopeeIdSchema } from '../model';
import { assistantAccount } from './metrics';
import { requireAssistantJobLease, type AssistantJobAttempt } from './job-lease';

/** Use the first complete snapshot of both listings as the experiment baseline. */
export async function startReadyCloneExperiments(
  userId: string,
  runId: string,
  attempt?: AssistantJobAttempt,
) {
  const config = getShopeeConfiguration();
  if (!config) {
    return;
  }

  const applicationId = shopeeApplicationId(config);
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`assistant-experiment:${userId}`}))`,
    );
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
    if (attempt) {
      await requireAssistantJobLease(tx, attempt);
    }

    const [run] = await tx
      .select({
        id: shopeeCollectionRuns.id,
        shopId: shopeeCollectionRuns.shopId,
        applicationId: shopeeCollectionRuns.applicationId,
        authorizationId: shopeeCollectionRuns.authorizationId,
        startedAt: shopeeCollectionRuns.startedAt,
      })
      .from(shopeeCollectionRuns)
      .where(
        and(
          eq(shopeeCollectionRuns.id, runId),
          eq(shopeeCollectionRuns.userId, userId),
          eq(shopeeCollectionRuns.applicationId, applicationId),
          eq(shopeeCollectionRuns.status, 'completed'),
        ),
      );
    if (!run?.authorizationId) {
      return;
    }

    const [connection] = await tx
      .select({ id: shopeeConnections.authorizationId })
      .from(shopeeConnections)
      .where(
        and(
          shopeeConnectionFor(userId, applicationId),
          eq(shopeeConnections.shopId, run.shopId),
          eq(shopeeConnections.authorizationId, run.authorizationId),
          isNull(shopeeConnections.revokedAt),
        ),
      )
      .for('share');
    const [account] = await assistantAccount(tx, userId, 'sll', sql`statement_timestamp()`).for(
      'share',
    );
    if (!connection || !account || !canUseShopee(config, userId, account.role)) {
      return;
    }

    const clones = await tx
      .select({
        id: storeAutomationJobs.id,
        sourceItemId: sql<unknown>`${storeAutomationJobs.payload} -> 'item_id'`,
        createdItemId: sql<unknown>`${storeAutomationJobs.result} -> 'itemId'`,
      })
      .from(storeAutomationJobs)
      .where(
        and(
          eq(storeAutomationJobs.userId, userId),
          eq(storeAutomationJobs.kind, 'clone'),
          eq(storeAutomationJobs.status, 'completed'),
          eq(storeAutomationJobs.shopId, String(run.shopId)),
          eq(storeAutomationJobs.applicationId, run.applicationId),
          eq(storeAutomationJobs.authorizationId, connection.id),
          lte(storeAutomationJobs.completedAt, run.startedAt),
          sql`not exists (
            select 1 from ${assistantCategoryExperiments}
            where ${assistantCategoryExperiments.userId} = ${userId}
              and ${assistantCategoryExperiments.shopId} = ${run.shopId}
              and ${assistantCategoryExperiments.applicationId} = ${run.applicationId}
              and to_jsonb(${assistantCategoryExperiments.leftItemId}) = ${storeAutomationJobs.payload} -> 'item_id'
              and to_jsonb(${assistantCategoryExperiments.rightItemId}) = ${storeAutomationJobs.result} -> 'itemId'
          )`,
        ),
      );
    const listingIds = new Set<number>();
    const pairs = new Map<string, { sourceId: number; createdId: number }>();
    for (const clone of clones) {
      const source = shopeeIdSchema.safeParse(clone.sourceItemId);
      const created = shopeeIdSchema.safeParse(clone.createdItemId);
      if (!source.success || !created.success || source.data === created.data) {
        console.warn('[assistant] Clone has invalid listing IDs.', { jobId: clone.id });
        continue;
      }

      listingIds.add(source.data);
      listingIds.add(created.data);
      pairs.set(`${source.data}:${created.data}`, {
        sourceId: source.data,
        createdId: created.data,
      });
    }

    if (!pairs.size) {
      return;
    }

    const itemIdArray = `{${[...listingIds].join(',')}}`;
    const snapshots = await tx
      .select({
        itemId: shopeeMetricSnapshots.itemId,
        categoryId: shopeeMetricSnapshots.categoryId,
      })
      .from(shopeeMetricSnapshots)
      .where(
        and(
          eq(shopeeMetricSnapshots.runId, run.id),
          sql`${shopeeMetricSnapshots.itemId} = any(${itemIdArray}::bigint[])`,
        ),
      );
    const categoryByItem = new Map(snapshots.map((row) => [row.itemId, row.categoryId]));
    const created = [];
    for (const { sourceId, createdId } of pairs.values()) {
      const sourceCategory = categoryByItem.get(sourceId);
      const createdCategory = categoryByItem.get(createdId);
      if (
        !shopeeIdSchema.safeParse(sourceCategory).success ||
        !shopeeIdSchema.safeParse(createdCategory).success ||
        sourceCategory === createdCategory
      ) {
        continue;
      }

      created.push({
        userId,
        shopId: run.shopId,
        applicationId: run.applicationId,
        leftItemId: sourceId,
        rightItemId: createdId,
        baselineRunId: run.id,
        minViews: 100,
      });
    }
    if (created.length) {
      await tx.insert(assistantCategoryExperiments).values(created);
    }
  });
}
