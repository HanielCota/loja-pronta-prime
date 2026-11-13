import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  assistantJobs,
  assistantPublicationItems,
  shopeeConnections,
  supplierCatalog,
  supplierPublicationMappings,
} from '@/server/db/schema';
import { prepareSupplierProduct } from '@/features/shopee/catalog';
import { shopeeApplicationId } from '@/features/shopee/authorization';
import { shopeeConnectionFor } from '@/features/shopee/server/connection';
import { assertAssistantAccess } from './metrics';
import { publicationPayloadSchema } from '../model';

import { matchesSupplierOffer } from '../supplier-offer';
import { publicationOfferFingerprint } from '../publication-selection';
import { canPublishSupplierOffers } from './supplier-publication-policy';

/** Reconfirmation refreshes the existing item's approval for its current authorization. */
export async function publicationCorrections(userId: string) {
  let config;
  try {
    config = await assertAssistantAccess(userId, 'loja-pronta');
  } catch {
    return [];
  }
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(shopeeConnectionFor(userId, shopeeApplicationId(config)));
  if (!connection || connection.revokedAt) return [];
  if (!canPublishSupplierOffers(userId, connection.shopId)) {
    return [];
  }

  const rows = await db
    .select({
      item: assistantPublicationItems,
      catalog: supplierCatalog,
      mapping: supplierPublicationMappings,
    })
    .from(assistantPublicationItems)
    .innerJoin(
      supplierCatalog,
      and(
        eq(supplierCatalog.supplierId, assistantPublicationItems.supplierId),
        eq(supplierCatalog.sku, assistantPublicationItems.sku),
      ),
    )
    .innerJoin(
      supplierPublicationMappings,
      and(
        eq(supplierPublicationMappings.userId, assistantPublicationItems.userId),
        eq(supplierPublicationMappings.shopId, assistantPublicationItems.shopId),
        eq(supplierPublicationMappings.applicationId, assistantPublicationItems.applicationId),
        eq(supplierPublicationMappings.supplierId, assistantPublicationItems.supplierId),
        eq(supplierPublicationMappings.sku, assistantPublicationItems.sku),
      ),
    )
    .innerJoin(
      assistantJobs,
      and(
        eq(
          assistantJobs.deduplicationKey,
          sql`'publish:' || ${assistantPublicationItems.id}::text`,
        ),
        eq(assistantJobs.status, 'blocked'),
      ),
    )
    .where(
      and(
        eq(assistantPublicationItems.userId, userId),
        eq(assistantPublicationItems.shopId, connection.shopId),
        eq(assistantPublicationItems.applicationId, connection.applicationId),
        inArray(assistantPublicationItems.status, ['pending', 'failed']),
      ),
    );
  return rows.flatMap(({ item, catalog, mapping }) => {
    const ready = prepareSupplierProduct(catalog.product, new Date());
    const parsed = publicationPayloadSchema.safeParse(mapping.payload);
    if (
      item.itemId !== null ||
      ready.status !== 'prepared' ||
      !('product' in ready) ||
      !parsed.success ||
      !matchesSupplierOffer(parsed.data, ready.product)
    )
      return [];
    return [
      {
        itemId: item.id,
        title: parsed.data.item_name,
        previousPrice: item.payload.original_price,
        price: parsed.data.original_price,
        stock: parsed.data.normal_stock,
        fingerprint: publicationOfferFingerprint(parsed.data, {
          ...item,
          authorizationId: connection.authorizationId,
        }),
      },
    ];
  });
}

export async function reauthorizePublicationItem(userId: string, itemId: string, expected: string) {
  const config = await assertAssistantAccess(userId, 'loja-pronta');
  if (!canPublishSupplierOffers(userId)) {
    return false;
  }

  return db.transaction(async (tx) => {
    const [job] = await tx
      .select()
      .from(assistantJobs)
      .where(
        and(
          eq(assistantJobs.userId, userId),
          eq(assistantJobs.deduplicationKey, `publish:${itemId}`),
          eq(assistantJobs.status, 'blocked'),
        ),
      )
      .for('update');
    if (!job) return false;
    const [item] = await tx
      .select()
      .from(assistantPublicationItems)
      .where(
        and(
          eq(assistantPublicationItems.userId, userId),
          eq(assistantPublicationItems.id, itemId),
          inArray(assistantPublicationItems.status, ['pending', 'failed']),
        ),
      )
      .for('update');
    const [connection] = await tx
      .select()
      .from(shopeeConnections)
      .where(
        and(
          shopeeConnectionFor(userId, shopeeApplicationId(config)),
          sql`${shopeeConnections.revokedAt} is null`,
        ),
      )
      .for('update');
    if (
      !item ||
      !connection ||
      !canPublishSupplierOffers(userId, connection.shopId) ||
      connection.shopId !== item.shopId ||
      connection.applicationId !== item.applicationId ||
      item.applicationId !== shopeeApplicationId(config)
    ) {
      return false;
    }

    const [catalog] = await tx
      .select()
      .from(supplierCatalog)
      .where(
        and(eq(supplierCatalog.supplierId, item.supplierId), eq(supplierCatalog.sku, item.sku)),
      )
      .for('share');
    const [mapping] = await tx
      .select()
      .from(supplierPublicationMappings)
      .where(
        and(
          eq(supplierPublicationMappings.userId, userId),
          eq(supplierPublicationMappings.shopId, item.shopId),
          eq(supplierPublicationMappings.applicationId, item.applicationId),
          eq(supplierPublicationMappings.supplierId, item.supplierId),
          eq(supplierPublicationMappings.sku, item.sku),
        ),
      )
      .for('share');
    if (!mapping || !catalog) return false;
    const ready = prepareSupplierProduct(catalog.product, new Date());
    const payload = publicationPayloadSchema.safeParse(mapping.payload);
    if (
      ready.status !== 'prepared' ||
      !('product' in ready) ||
      !payload.success ||
      item.itemId !== null ||
      !matchesSupplierOffer(payload.data, ready.product) ||
      publicationOfferFingerprint(payload.data, {
        ...item,
        authorizationId: connection.authorizationId,
      }) !== expected
    )
      return false;
    await tx
      .update(assistantPublicationItems)
      .set({
        payload: payload.data,
        authorizationId: connection.authorizationId,
        status: 'pending',
        failure: null,
        authorizedAt: new Date(),
      })
      .where(eq(assistantPublicationItems.id, item.id));
    await tx
      .update(assistantJobs)
      .set({ status: 'pending', failure: null, leaseUntil: null, runAt: new Date() })
      .where(eq(assistantJobs.id, job.id));
    return true;
  });
}
