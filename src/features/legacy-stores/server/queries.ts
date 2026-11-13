import { and, asc, eq, sql } from 'drizzle-orm';
import { cache } from 'react';
import { z } from 'zod';
import { MAX_PAGE, parsePageNumber } from '@/lib/search-params';
import { db } from '@/server/db';
import {
  legacyCustomers,
  legacyPurchaseReferences,
  legacyStoreProducts,
  legacyStores,
} from '@/server/db/schema';

const productCount = sql<number>`(select count(*)::int from ${legacyStoreProducts}
  where ${legacyStoreProducts.storeId}=${legacyStores.id})`;

export const listLegacyStoresForUser = cache(async (userId: string) =>
  db
    .select({ id: legacyStores.id, record: legacyStores.record, products: productCount })
    .from(legacyStores)
    .innerJoin(legacyCustomers, eq(legacyStores.customerId, legacyCustomers.id))
    .where(eq(legacyCustomers.userId, userId))
    .orderBy(asc(legacyStores.id)),
);

export const LEGACY_PRODUCTS_PAGE_SIZE = 30;
const storeIdSchema = z.guid();
type ReadTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const readSnapshot = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

export async function getLegacyMembershipForUser(userId: string) {
  const [customer] = await db
    .select({ record: legacyCustomers.record, id: legacyCustomers.id })
    .from(legacyCustomers)
    .where(eq(legacyCustomers.userId, userId));
  if (!customer) {
    return null;
  }

  const purchases = await db
    .select({ transaction: legacyPurchaseReferences.transactionId })
    .from(legacyPurchaseReferences)
    .where(eq(legacyPurchaseReferences.customerId, customer.id))
    .orderBy(asc(legacyPurchaseReferences.transactionId));
  return { customer: customer.record, purchases };
}

async function readStore(tx: ReadTransaction, userId: string, id: string) {
  const [store] = await tx
    .select({
      id: legacyStores.id,
      customerId: legacyStores.customerId,
      record: legacyStores.record,
    })
    .from(legacyStores)
    .innerJoin(legacyCustomers, eq(legacyStores.customerId, legacyCustomers.id))
    .where(and(eq(legacyStores.id, id), eq(legacyCustomers.userId, userId)))
    .limit(1);
  if (!store) {
    return null;
  }

  // A linked store can supply products only while it belongs to this same customer and account.
  const linkedId = storeIdSchema.safeParse(store.record.loja_shopee_vinculada_id);
  const [linked] = linkedId.success
    ? await tx
        .select({ id: legacyStores.id, record: legacyStores.record })
        .from(legacyStores)
        .where(
          and(eq(legacyStores.id, linkedId.data), eq(legacyStores.customerId, store.customerId)),
        )
        .limit(1)
    : [];
  const productStoreId = linked?.id ?? store.id;
  const [total] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(legacyStoreProducts)
    .where(eq(legacyStoreProducts.storeId, productStoreId));
  return { ...store, linked, productStoreId, total: total?.count ?? 0 };
}

export async function getLegacyStoreSummaryForUser(userId: string, id: string) {
  if (!storeIdSchema.safeParse(id).success) {
    return null;
  }

  return db.transaction((tx) => readStore(tx, userId, id), readSnapshot);
}

export async function getLegacyStoreForUser(
  userId: string,
  id: string,
  requestedPage?: string | string[],
) {
  if (!storeIdSchema.safeParse(id).success) {
    return null;
  }

  return db.transaction(async (tx) => {
    const store = await readStore(tx, userId, id);
    if (!store) {
      return null;
    }

    const pages = Math.min(
      MAX_PAGE,
      Math.max(1, Math.ceil(store.total / LEGACY_PRODUCTS_PAGE_SIZE)),
    );
    const page = Math.min(parsePageNumber(requestedPage), pages);
    const products = store.total
      ? await tx
          .select({ id: legacyStoreProducts.id, record: legacyStoreProducts.record })
          .from(legacyStoreProducts)
          .where(eq(legacyStoreProducts.storeId, store.productStoreId))
          .orderBy(asc(legacyStoreProducts.id))
          .limit(LEGACY_PRODUCTS_PAGE_SIZE)
          .offset((page - 1) * LEGACY_PRODUCTS_PAGE_SIZE)
      : [];
    const purchases = await tx
      .select({ transaction: legacyPurchaseReferences.transactionId })
      .from(legacyPurchaseReferences)
      .where(
        and(
          eq(legacyPurchaseReferences.storeId, store.id),
          eq(legacyPurchaseReferences.customerId, store.customerId),
        ),
      )
      .orderBy(asc(legacyPurchaseReferences.transactionId));
    return { ...store, products, purchases, page, pages };
  }, readSnapshot);
}
