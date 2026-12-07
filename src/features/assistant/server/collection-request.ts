import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { assistantJobs, shopeeConnections } from '@/server/db/schema';
import { canUseShopee, shopeeApplicationId } from '@/features/shopee/authorization';
import { shopeeConnectionFor } from '@/features/shopee/server/connection';
import { getShopeeConfiguration } from '@/features/shopee/server/client';
import { currentProgressAccount, type ProgressActor } from '@/features/sll/server/progress-access';

/** Queue a local request without refreshing provider credentials in the browser request. */
export async function requestStoreCollection(actor: ProgressActor): Promise<boolean> {
  const config = getShopeeConfiguration();
  if (!config) {
    return false;
  }

  const { userId } = actor;
  const applicationId = shopeeApplicationId(config);
  return db.transaction(async (tx) => {
    const account = await currentProgressAccount(tx, actor, 'pri');
    if (!account || !canUseShopee(config, userId, account.role)) {
      return false;
    }

    const [connection] = await tx
      .select({ authorizationId: shopeeConnections.authorizationId })
      .from(shopeeConnections)
      .where(and(shopeeConnectionFor(userId, applicationId), isNull(shopeeConnections.revokedAt)))
      .for('share');
    if (!connection) {
      return false;
    }

    const [pending] = await tx
      .select({ id: assistantJobs.id })
      .from(assistantJobs)
      .where(
        and(
          eq(assistantJobs.userId, userId),
          eq(assistantJobs.kind, 'collect'),
          eq(assistantJobs.collectionAuthorizationId, connection.authorizationId),
          sql`((${assistantJobs.status} = 'pending' and ${assistantJobs.runAt} <= statement_timestamp())
          or (${assistantJobs.status} = 'running' and ${assistantJobs.leaseUntil} > statement_timestamp()))`,
        ),
      )
      .limit(1);
    if (pending) {
      return true;
    }

    await tx
      .insert(assistantJobs)
      .values({
        userId,
        kind: 'collect',
        collectionAuthorizationId: connection.authorizationId,
        deduplicationKey: sql`${`collect:manual:${userId}:${connection.authorizationId}:`} || floor(extract(epoch from statement_timestamp()) / 900)::text`,
      })
      .onConflictDoNothing();
    return true;
  });
}
