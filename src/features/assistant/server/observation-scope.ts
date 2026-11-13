import { and, eq, isNotNull, isNull, notExists, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { db } from '@/server/db';
import { shopeeCollectionRuns } from '@/server/db/schema';

export type ObservationShop = { shopId: number; applicationId: string; authorizationId: string };

/** Preserve legacy-only history without mixing it with attributed collections. */
export function observationAuthorization(
  executor: Pick<typeof db, 'select'>,
  userId: string,
  { shopId, applicationId, authorizationId }: ObservationShop,
) {
  const known = alias(shopeeCollectionRuns, 'known_authorization_run');
  return or(
    eq(shopeeCollectionRuns.authorizationId, authorizationId),
    and(
      isNull(shopeeCollectionRuns.authorizationId),
      notExists(
        executor
          .select({ match: sql`1` })
          .from(known)
          .where(
            and(
              eq(known.userId, userId),
              eq(known.shopId, shopId),
              eq(known.applicationId, applicationId),
              isNotNull(known.authorizationId),
            ),
          ),
      ),
    ),
  );
}
