import { and, eq } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  assistantPublicationItems,
  shopeeConnections,
  supplierCatalog,
  supplierPublicationMappings,
} from '@/server/db/schema';
import { prepareSupplierProduct } from '@/features/shopee/catalog';
import { canUseShopee, shopeeApplicationId } from '@/features/shopee/authorization';
import { getShopeeConfiguration } from '@/features/shopee/server/client';
import { shopeeConnectionFor } from '@/features/shopee/server/connection';
import { matchesSupplierOffer } from '../supplier-offer';
import { publicationOfferFingerprint } from '../publication-selection';
import { publicationPayloadSchema } from '../model';
import { canPublishSupplierOffers } from './supplier-publication-policy';

/** Offer current supplier products prepared for this account and application. */
export async function availableSupplierProducts(userId: string, role: string | null | undefined) {
  const config = getShopeeConfiguration();
  if (!config || !canUseShopee(config, userId, role))
    return { status: 'connection' as const, products: [] };
  const [connection] = await db
    .select()
    .from(shopeeConnections)
    .where(shopeeConnectionFor(userId, shopeeApplicationId(config)));
  if (!connection || connection.revokedAt) return { status: 'connection' as const, products: [] };
  if (!canPublishSupplierOffers(userId, connection.shopId)) {
    return { status: 'preparing' as const, products: [] };
  }

  const rows = await db
    .select({ catalog: supplierCatalog, mapping: supplierPublicationMappings })
    .from(supplierPublicationMappings)
    .innerJoin(
      supplierCatalog,
      and(
        eq(supplierCatalog.supplierId, supplierPublicationMappings.supplierId),
        eq(supplierCatalog.sku, supplierPublicationMappings.sku),
      ),
    )
    .where(
      and(
        eq(supplierPublicationMappings.userId, userId),
        eq(supplierPublicationMappings.shopId, connection.shopId),
        eq(supplierPublicationMappings.applicationId, connection.applicationId),
      ),
    );
  const used = await db
    .select({ sku: assistantPublicationItems.sku })
    .from(assistantPublicationItems)
    .where(
      and(
        eq(assistantPublicationItems.userId, userId),
        eq(assistantPublicationItems.shopId, connection.shopId),
        eq(assistantPublicationItems.applicationId, connection.applicationId),
      ),
    );
  const usedSkus = new Set(used.map(({ sku }) => sku));
  const now = new Date();
  const products = rows.flatMap(({ catalog, mapping }) => {
    if (usedSkus.has(catalog.sku)) {
      return [];
    }

    const ready = prepareSupplierProduct(catalog.product, now);
    const payload = publicationPayloadSchema.safeParse(mapping.payload);
    if (ready.status !== 'prepared' || !('product' in ready) || !payload.success) {
      return [];
    }

    if (!matchesSupplierOffer(payload.data, ready.product)) {
      return [];
    }

    return [
      {
        ...ready.product,
        title: payload.data.item_name,
        categoryId: payload.data.category_id,
        quantity: payload.data.normal_stock,
        fingerprint: publicationOfferFingerprint(payload.data, {
          userId,
          shopId: connection.shopId,
          applicationId: connection.applicationId,
          authorizationId: connection.authorizationId,
        }),
      },
    ];
  });
  return { status: 'ready' as const, products };
}
