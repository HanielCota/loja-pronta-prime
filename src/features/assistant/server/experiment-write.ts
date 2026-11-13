import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  assistantCategoryExperiments,
  shopeeCollectionRuns,
  shopeeConnections,
  shopeeMetricSnapshots,
} from '@/server/db/schema';
import { canUseShopee, shopeeApplicationId } from '@/features/shopee/authorization';
import { getShopeeConfiguration } from '@/features/shopee/server/client';
import { shopeeConnectionFor } from '@/features/shopee/server/connection';
import { observationAuthorization } from './observation-scope';
import { currentProgressAccount, type ProgressActor } from '@/features/sll/server/progress-access';

type ExperimentSelection = { left: number; right: number; minViews: number };

/** Save against the current complete collection after rechecking access and the connection. */
export async function saveCategoryExperiment(
  actor: ProgressActor,
  selection: ExperimentSelection,
): Promise<boolean> {
  const config = getShopeeConfiguration();
  if (!config) {
    return false;
  }

  const { userId } = actor;
  const applicationId = shopeeApplicationId(config);
  const connectionScope = and(
    shopeeConnectionFor(userId, applicationId),
    isNull(shopeeConnections.revokedAt),
  );
  const [requestedConnection] = await db
    .select({ authorizationId: shopeeConnections.authorizationId })
    .from(shopeeConnections)
    .where(connectionScope);
  if (!requestedConnection) {
    return false;
  }

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`assistant-experiment:${userId}`}))`,
    );
    const account = await currentProgressAccount(tx, actor, 'pri', { allowStaffVisit: false });
    if (!account || !canUseShopee(config, userId, account.role)) {
      return false;
    }

    const [connection] = await tx
      .select({ shopId: shopeeConnections.shopId })
      .from(shopeeConnections)
      .where(
        and(
          connectionScope,
          eq(shopeeConnections.authorizationId, requestedConnection.authorizationId),
        ),
      )
      .for('share');
    if (!connection) {
      return false;
    }

    const [baseline] = await tx
      .select({ id: shopeeCollectionRuns.id })
      .from(shopeeCollectionRuns)
      .where(
        and(
          eq(shopeeCollectionRuns.userId, userId),
          eq(shopeeCollectionRuns.applicationId, applicationId),
          eq(shopeeCollectionRuns.shopId, connection.shopId),
          observationAuthorization(tx, userId, {
            shopId: connection.shopId,
            applicationId,
            authorizationId: requestedConnection.authorizationId,
          }),
          eq(shopeeCollectionRuns.status, 'completed'),
          sql`${shopeeCollectionRuns.startedAt} <= statement_timestamp()`,
          sql`(${shopeeCollectionRuns.completedAt} is null or ${shopeeCollectionRuns.completedAt} <= statement_timestamp())`,
        ),
      )
      .orderBy(desc(shopeeCollectionRuns.startedAt), desc(shopeeCollectionRuns.id))
      .limit(1);
    if (!baseline) {
      return false;
    }

    const snapshots = await tx
      .select({ categoryId: shopeeMetricSnapshots.categoryId })
      .from(shopeeMetricSnapshots)
      .where(
        and(
          eq(shopeeMetricSnapshots.runId, baseline.id),
          inArray(shopeeMetricSnapshots.itemId, [selection.left, selection.right]),
        ),
      );
    const categories = snapshots.map(({ categoryId }) => categoryId);
    if (
      categories.some((id) => id === null || !Number.isSafeInteger(id) || id <= 0) ||
      new Set(categories).size !== 2
    ) {
      return false;
    }

    const [existing] = await tx
      .select({ id: assistantCategoryExperiments.id })
      .from(assistantCategoryExperiments)
      .where(
        and(
          eq(assistantCategoryExperiments.userId, userId),
          eq(assistantCategoryExperiments.leftItemId, selection.left),
          eq(assistantCategoryExperiments.rightItemId, selection.right),
          eq(assistantCategoryExperiments.baselineRunId, baseline.id),
        ),
      );
    if (!existing) {
      await tx.insert(assistantCategoryExperiments).values({
        userId,
        shopId: connection.shopId,
        applicationId,
        baselineRunId: baseline.id,
        leftItemId: selection.left,
        rightItemId: selection.right,
        minViews: selection.minViews,
      });
    }

    return true;
  });
}
