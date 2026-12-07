import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { z } from 'zod';
import { findListingsBySku } from '@/features/shopee/server/listing-search';
import { prepareSupplierProduct } from '@/features/shopee/catalog';
import {
  reportedShopeePriceCents,
  shopeePriceCents,
  shopeeReportedPriceSchema,
} from '@/features/shopee/price';
import { shopeeApplicationId, type ShopeeConfiguration } from '@/features/shopee/authorization';
import { setTimeout as delay } from 'node:timers/promises';
import { prepareRecoveredShopeeProduct } from './publication-preparation';
import { guardShopeeWrites } from '@/features/shopee/server/connection';
import {
  addShopeeItem,
  readShopeeResource,
  writeShopeeResource,
} from '@/features/shopee/server/resources';
import { readProductModels, modelsMatchPublication } from '@/features/shopee/server/variations';
import { importedProduct } from './catalog-data';
import { recoveredImageKey, recoveredProductImages } from '../catalog-import';
import { legacyRecordHash } from '../recovery';
import {
  recoveredPublicationFingerprint,
  recoveredListingPayload,
  type RecoveredListingPayload,
} from '../publication';
import type { RecoveredPublication } from './publication-data';

type Dependencies = {
  enabled(): boolean;
  assertAccess(userId: string): Promise<ShopeeConfiguration>;
  readAccess(
    userId: string,
    config: ShopeeConfiguration,
    authorizationId: string,
  ): Promise<{ shopId: number; accessToken: string; authorizationId: string }>;
  readImage(key: string, maxBytes: number): Promise<Uint8Array | null>;
  fetcher?: typeof fetch;
  waitForItem?: () => Promise<void>;
};

const itemIdSchema = z.number().int().positive().safe();
const historicalListing = z.object({
  item_list: z.array(z.object({ item_id: itemIdSchema, item_status: z.string() })).max(1),
});
const publicationListing = z.object({
  item_list: z
    .array(
      z.object({
        item_id: itemIdSchema,
        item_sku: z.string(),
        item_name: z.string(),
        category_id: itemIdSchema,
        item_status: z.string(),
        has_model: z.boolean(),
        price_info: z.array(shopeeReportedPriceSchema).optional(),
        stock_info_v2: z
          .object({
            summary_info: z.object({ total_available_stock: z.number().int().nonnegative() }),
          })
          .optional(),
      }),
    )
    .length(1),
});

/** A claimed confirmation authorizes one listing attempt. Unknown writes are never retried. */
export async function executeRecoveredPublication(
  pool: Pool,
  row: RecoveredPublication,
  deps: Dependencies,
) {
  let listing: RecoveredListingPayload | undefined;
  try {
    if (!row.lease_id || row.status !== 'preparing') {
      return 'stale';
    }

    const authorizationId = row.authorization_id;
    if (!authorizationId) {
      throw new Error('authorization-changed');
    }

    const {
      rows: [scope],
    } = await pool.query<{
      product_id: string;
      historical_shop: string | null;
      historical_item: string | null;
      authorization_active: boolean;
      active_claim: boolean;
    }>(
      `SELECT i.product_id,s.record->>'shopee_shop_id' historical_shop,p.record->>'shopee_item_id' historical_item,
        EXISTS (SELECT 1 FROM shopee_connections c WHERE c.user_id=i.user_id AND c.application_id=$3
          AND c.shop_id=$4 AND c.authorization_id=$5 AND c.revoked_at IS NULL) authorization_active,
        EXISTS (SELECT 1 FROM legacy_catalog_publications q WHERE q.id=$6 AND q.import_id=i.id
          AND q.lease_id=$7 AND q.status='preparing' AND q.lease_until>clock_timestamp()) active_claim
      FROM legacy_catalog_imports i JOIN legacy_stores s ON s.id=i.store_id JOIN legacy_store_products p ON p.id=i.product_id
      WHERE i.id=$1 AND i.user_id=$2`,
      [
        row.import_id,
        row.user_id,
        row.application_id,
        row.shop_id,
        authorizationId,
        row.id,
        row.lease_id,
      ],
    );
    if (!scope || !row.intent || !row.expires_at || !row.confirmed_at) {
      throw new Error('scope');
    }

    if (!scope.active_claim) {
      return 'stale';
    }

    if (!scope.authorization_active) {
      throw new Error('authorization-changed');
    }

    const intent = row.intent;
    const expectedFingerprint = recoveredPublicationFingerprint({
      importId: row.import_id,
      applicationId: row.application_id,
      shopId: row.shop_id,
      authorizationId,
      context: row.context,
      intent,
      expiresAt: row.expires_at,
    });
    if (row.fingerprint !== expectedFingerprint) {
      throw new Error('fingerprint');
    }

    const config = await deps.assertAccess(row.user_id);
    if (
      config.SHOPEE_ENVIRONMENT !== 'live' ||
      shopeeApplicationId(config) !== row.application_id
    ) {
      throw new Error('authorization-changed');
    }

    const access = await deps.readAccess(row.user_id, config, authorizationId);
    if (access.authorizationId !== authorizationId || access.shopId !== row.shop_id) {
      throw new Error('authorization-changed');
    }

    const guard = async () => {
      const currentConfig = await deps.assertAccess(row.user_id);
      const now = new Date();
      if (
        !deps.enabled() ||
        currentConfig.SHOPEE_ENVIRONMENT !== 'live' ||
        shopeeApplicationId(currentConfig) !== row.application_id ||
        row.expires_at! <= now ||
        prepareSupplierProduct(intent.offer, now).status !== 'prepared'
      ) {
        throw new Error('expired');
      }

      const imported = await importedProduct(pool, row.user_id, scope.product_id);
      if (
        !imported ||
        imported.id !== row.import_id ||
        imported.revision !== intent.revision ||
        imported.source_hash !== intent.sourceHash ||
        legacyRecordHash(imported.product) !== intent.productHash
      )
        throw new Error('changed');
      const renewed = await pool.query(
        `UPDATE legacy_catalog_publications p SET lease_until=clock_timestamp()+interval '10 minutes',updated_at=statement_timestamp()
        WHERE p.id=$1 AND p.lease_id=$2 AND p.lease_until>clock_timestamp()
        AND p.expires_at>clock_timestamp() AND p.status in ('preparing','sending') AND p.fingerprint=$3
        AND EXISTS (SELECT 1 FROM shopee_connections c WHERE c.user_id=p.user_id AND c.shop_id=p.shop_id
          AND c.application_id=p.application_id AND c.authorization_id=p.authorization_id AND c.revoked_at IS NULL) RETURNING p.id`,
        [row.id, row.lease_id, row.fingerprint],
      );
      if (renewed.rowCount !== 1) {
        throw new Error('lease');
      }

      return imported.product;
    };
    const send = guardShopeeWrites(
      row.user_id,
      config,
      access,
      deps.fetcher ?? fetch,
      async (connection, input) => {
        if (!deps.enabled()) {
          return false;
        }

        const path = new URL(input instanceof Request ? input.url : input).pathname;
        if (path === '/api/v2/product/add_item') {
          if (!listing) {
            return false;
          }

          // Commit the sending state inside the Shopee lock, immediately before dispatch.
          const reserved = await connection.execute(sql`
            update legacy_catalog_publications
            set payload=${JSON.stringify(listing)}::jsonb,status='sending',updated_at=statement_timestamp()
            where id=${row.id} and lease_id=${row.lease_id} and status='preparing'
              and lease_until>clock_timestamp() and expires_at>clock_timestamp()
            returning id
          `);
          return reserved.rowCount === 1;
        }

        const expectedStatus =
          path === '/api/v2/media_space/upload_image' ? 'preparing' : 'sending';
        const active = await connection.execute(sql`
          select 1 from legacy_catalog_publications
          where id=${row.id} and lease_id=${row.lease_id} and status=${expectedStatus}
            and lease_until>clock_timestamp() and expires_at>clock_timestamp()
        `);
        return active.rowCount === 1;
      },
    );
    const fetcher = (async (url, init) => {
      await guard();
      return send(url, init);
    }) as typeof fetch;
    const product = await guard();
    const assets = new Map(
      recoveredProductImages(product)
        .slice(0, 9)
        .map((asset) => [`https://recovered.invalid/images/${asset.sha256}`, asset]),
    );
    if (
      scope.historical_shop === String(access.shopId) &&
      scope.historical_item &&
      /^[1-9]\d{0,15}$/.test(scope.historical_item)
    ) {
      const oldId = Number(scope.historical_item);
      if (!Number.isSafeInteger(oldId)) {
        throw new Error('scope');
      }

      const old = await readShopeeResource(
        config,
        access,
        '/api/v2/product/get_item_base_info',
        historicalListing,
        { item_id_list: String(oldId) },
        fetcher,
      );
      const [item] = old.item_list;
      if (item) {
        if (item.item_id !== oldId) {
          throw new Error('verification');
        }

        if (item.item_status !== 'DELETED') {
          throw new Error('duplicate');
        }
      }
    }
    if ((await findListingsBySku(config, access, intent.offer.sku, fetcher)).length)
      throw new Error('duplicate');
    const payload = await prepareRecoveredShopeeProduct(
      config,
      access,
      intent,
      fetcher,
      async (url, _hosts, limit) => {
        await guard();
        const asset = assets.get(url);
        const key = asset && recoveredImageKey(asset);
        if (
          !asset ||
          !key ||
          !Number.isSafeInteger(asset.bytes) ||
          asset.bytes <= 0 ||
          asset.bytes > limit
        ) {
          throw new Error('image');
        }

        const bytes = await deps.readImage(key, asset.bytes);
        if (
          !bytes ||
          bytes.byteLength !== asset.bytes ||
          createHash('sha256').update(bytes).digest('hex') !== asset.sha256
        ) {
          throw new Error('image');
        }

        return {
          bytes: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
          contentType: asset.contentType,
        };
      },
    );
    await guard();
    listing = recoveredListingPayload(payload, intent);
    const { variations } = payload;
    // Keep every new listing hidden until the complete product has been read back.
    const result = await addShopeeItem(config, access, listing.base, fetcher);
    const stored = await pool.query(
      "UPDATE legacy_catalog_publications SET item_id=$3,updated_at=statement_timestamp() WHERE id=$1 AND lease_id=$2 AND status='sending' AND lease_until>clock_timestamp() RETURNING id",
      [row.id, row.lease_id, result.item_id],
    );
    if (stored.rowCount !== 1) throw new Error('lease');
    if (variations) {
      await (deps.waitForItem ?? (() => delay(5000)))();
      await guard();
      await writeShopeeResource(
        config,
        access,
        '/api/v2/product/init_tier_variation',
        { item_id: result.item_id, ...listing.variations },
        z.object({}),
        fetcher,
      );
    }

    const verify = async (status: 'UNLIST' | 'NORMAL') => {
      const actual = await readShopeeResource(
        config,
        access,
        '/api/v2/product/get_item_base_info',
        publicationListing,
        { item_id_list: String(result.item_id) },
        fetcher,
      );
      const [item] = actual.item_list;
      if (
        !item ||
        item.item_id !== result.item_id ||
        item.item_sku !== payload.item_sku ||
        item.item_name !== payload.item_name ||
        item.category_id !== payload.category_id ||
        item.item_status !== status ||
        item.has_model !== Boolean(variations)
      ) {
        throw new Error('verification');
      }

      if (variations) {
        const models = await readProductModels(config, access, result.item_id, fetcher);
        if (!modelsMatchPublication(models, variations)) {
          throw new Error('models');
        }
      } else {
        const expectedPrice = shopeePriceCents(payload.original_price);
        if (
          expectedPrice === null ||
          reportedShopeePriceCents(item.price_info) !== expectedPrice ||
          item.stock_info_v2?.summary_info.total_available_stock !== payload.normal_stock
        ) {
          throw new Error('offer');
        }
      }
    };
    await verify('UNLIST');
    await writeShopeeResource(
      config,
      access,
      '/api/v2/product/update_item',
      { item_id: result.item_id, item_status: 'NORMAL' },
      z.object({}),
      fetcher,
    );
    await verify('NORMAL');
    const finished = await pool.query(
      "UPDATE legacy_catalog_publications SET status='published',failure=null,lease_id=null,lease_until=null,updated_at=statement_timestamp() WHERE id=$1 AND lease_id=$2 AND status='sending' AND lease_until>clock_timestamp() RETURNING id",
      [row.id, row.lease_id],
    );
    if (finished.rowCount !== 1) throw new Error('lease');
    return 'published';
  } catch (error) {
    const reason =
      error instanceof Error &&
      ['duplicate', 'image', 'changed', 'expired', 'authorization-changed'].includes(error.message)
        ? error.message
        : 'preflight';
    const stopped = await pool.query<{ status: 'unknown' | 'blocked' }>(
      `UPDATE legacy_catalog_publications
      SET status=CASE WHEN status='sending' THEN 'unknown' ELSE 'blocked' END,
          failure=CASE WHEN status='sending' THEN 'unconfirmed-write' ELSE $3 END,
          lease_id=null,lease_until=null,updated_at=statement_timestamp()
      WHERE id=$1 AND lease_id=$2 AND status IN ('preparing','sending') AND lease_until>clock_timestamp()
      RETURNING status`,
      [row.id, row.lease_id, reason],
    );
    return stopped.rows[0]?.status ?? 'stale';
  }
}
