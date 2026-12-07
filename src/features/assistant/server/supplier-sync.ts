import { isDeepStrictEqual } from 'node:util';
import { and, asc, eq, inArray, lt, isNull, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { db } from '@/server/db';
import {
  supplierFeedSubscriptions,
  supplierFeedWatermarks,
  supplierCatalog,
  supplierPublicationMappings,
  shopeeConnections,
} from '@/server/db/schema';
import {
  configuredSupplierSources,
  supplierFeedSnapshotSchema,
} from '@/features/shopee/supplier-feed';
import { downloadPublicFile } from '@/features/shopee/server/remote-file';
import { publicationPayloadSchema } from '../model';
import { prepareShopeeProduct } from '@/features/shopee/server/preparation';
import {
  guardShopeeWrites,
  readShopeeAccess,
  shopeeConnectionFor,
} from '@/features/shopee/server/connection';
import { canUseShopee, shopeeApplicationId } from '@/features/shopee/authorization';
import { assistantAccount, assertAssistantAccess } from './metrics';
import { canPrepareSupplierFeed, supplierPublicationPilot } from './supplier-publication-policy';

const nextAssistedCatalogSync = new Map<string, number>();
const CATALOG_BATCH_SIZE = 100;
const compareSku = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** O feed só prepara ofertas. Publicar continua exigindo confirmação da aluna. */
export async function syncSupplierFeeds(
  dependencies: {
    download?: typeof downloadPublicFile;
    prepare?: typeof prepareShopeeProduct;
  } = {},
) {
  const download = dependencies.download ?? downloadPublicFile;
  const prepare = dependencies.prepare ?? prepareShopeeProduct;
  const pilot = supplierPublicationPilot();
  for (const source of configuredSupplierSources()) {
    const refreshAssistedCatalog =
      source.id === process.env.SHOPEE_ASSISTED_SUPPLIER_ID &&
      Date.now() >= (nextAssistedCatalogSync.get(source.id) ?? 0);
    // Lida de novo depois da trava: outra rodada pode ter atendido as mesmas inscrições. Piloto
    // inválido (null) não prepara nada; piloto válido só a loja dele.
    const loadDue = async (executor: Pick<typeof db, 'select'>) => {
      if (pilot === null) return [];
      return executor
        .select()
        .from(supplierFeedSubscriptions)
        .where(
          and(
            eq(supplierFeedSubscriptions.supplierId, source.id),
            pilot ? eq(supplierFeedSubscriptions.userId, pilot.userId) : undefined,
            or(
              isNull(supplierFeedSubscriptions.updatedAt),
              lt(
                supplierFeedSubscriptions.updatedAt,
                new Date(Date.now() - source.intervalSeconds * 1000),
              ),
            ),
          ),
        )
        .orderBy(
          sql`${supplierFeedSubscriptions.updatedAt} asc nulls first`,
          asc(supplierFeedSubscriptions.userId),
        )
        .limit(20);
    };
    let due = await loadDue(db);
    if (!due.length && !refreshAssistedCatalog) {
      continue;
    }

    const client = await db.$client.connect();
    const key = `supplier-feed:${source.id}`;
    const executor = drizzle(client);
    let acquired = false;
    let discard = false;
    try {
      try {
        const lock = await client.query<{ locked: boolean }>(
          'select pg_try_advisory_lock(hashtext($1)) as locked',
          [key],
        );
        acquired = lock.rows[0]?.locked === true;
      } catch (error) {
        discard = true;
        throw error;
      }

      if (!acquired) {
        continue;
      }

      due = await loadDue(executor);
      if (!due.length && !refreshAssistedCatalog) {
        continue;
      }

      if (source.id === process.env.SHOPEE_ASSISTED_SUPPLIER_ID) {
        nextAssistedCatalogSync.set(source.id, Date.now() + source.intervalSeconds * 1000);
      }

      const updateSubscription = (
        subscription: (typeof due)[number],
        changes: Pick<Partial<typeof supplierFeedSubscriptions.$inferInsert>, 'cursor' | 'failure'>,
      ) =>
        executor
          .update(supplierFeedSubscriptions)
          .set({ ...changes, updatedAt: new Date() })
          .where(
            and(
              eq(supplierFeedSubscriptions.userId, subscription.userId),
              eq(supplierFeedSubscriptions.supplierId, source.id),
              eq(supplierFeedSubscriptions.refreshId, subscription.refreshId),
            ),
          );
      const token = source.tokenEnv ? process.env[source.tokenEnv] : undefined;
      if (source.tokenEnv && !token) {
        throw new Error('Supplier credential is missing.');
      }

      const downloaded = await download(
        source.url,
        [new URL(source.url).hostname],
        5_000_000,
        token,
      );
      const snapshot = supplierFeedSnapshotSchema.parse(
        JSON.parse(downloaded.bytes.toString('utf8')),
      );
      const generatedAt = new Date(snapshot.generatedAt);
      const age = Date.now() - generatedAt.getTime();
      if (
        !Number.isFinite(age) ||
        age < 0 ||
        age > 15 * 60_000 ||
        snapshot.products.some((row) => row.supplierId !== source.id)
      ) {
        throw new Error('Supplier catalog is stale or incompatible.');
      }

      const productsBySku = snapshot.products.toSorted((a, b) => compareSku(a.sku, b.sku));
      const present = productsBySku.map((row) => row.sku);
      const snapshotTime = sql`${snapshot.generatedAt}::timestamptz`;
      await executor.transaction(async (tx) => {
        const [watermark] = await tx
          .insert(supplierFeedWatermarks)
          .values({ supplierId: source.id, generatedAt: snapshotTime })
          .onConflictDoUpdate({
            target: supplierFeedWatermarks.supplierId,
            set: { generatedAt: snapshotTime },
            setWhere: lt(supplierFeedWatermarks.generatedAt, snapshotTime),
          })
          .returning({ supplierId: supplierFeedWatermarks.supplierId });
        if (!watermark) {
          const [previous] = await tx
            .select({
              current: sql<boolean>`${supplierFeedWatermarks.generatedAt} = ${snapshotTime}`,
            })
            .from(supplierFeedWatermarks)
            .where(eq(supplierFeedWatermarks.supplierId, source.id));
          if (!previous?.current) {
            throw new Error('Supplier snapshot predates the latest accepted catalog.');
          }

          return;
        }

        for (let offset = 0; offset < productsBySku.length; offset += CATALOG_BATCH_SIZE) {
          const batch = productsBySku.slice(offset, offset + CATALOG_BATCH_SIZE);
          await tx
            .insert(supplierCatalog)
            .values(
              batch.map((product) => ({
                supplierId: source.id,
                sku: product.sku,
                product,
                updatedAt: sql`${product.updatedAt}::timestamptz`,
              })),
            )
            .onConflictDoUpdate({
              target: [supplierCatalog.supplierId, supplierCatalog.sku],
              set: { product: sql`excluded.product`, updatedAt: sql`excluded.updated_at` },
              setWhere: lt(supplierCatalog.updatedAt, sql`excluded.updated_at`),
            });
        }

        await tx
          .update(supplierCatalog)
          .set({
            updatedAt: snapshotTime,
            product: sql`jsonb_set(jsonb_set(jsonb_set(${supplierCatalog.product},
              '{stock}', '0'::jsonb), '{variants}', coalesce((
                select jsonb_agg(
                  case when jsonb_typeof(variant) = 'object'
                    then jsonb_set(variant, '{stock}', '0'::jsonb) else variant end
                  order by ordinal
                )
                from jsonb_array_elements(case when jsonb_typeof(${supplierCatalog.product}->'variants') = 'array'
                  then ${supplierCatalog.product}->'variants' else '[]'::jsonb end)
                with ordinality as variants(variant, ordinal)
              ), '[]'::jsonb)), '{updatedAt}', to_jsonb(${snapshot.generatedAt}::text))`,
          })
          .where(
            and(
              eq(supplierCatalog.supplierId, source.id),
              lt(supplierCatalog.updatedAt, snapshotTime),
              sql`jsonb_typeof(${supplierCatalog.product}) = 'object'`,
              sql`not (${supplierCatalog.sku} = any(array[${sql.join(
                present.map((sku) => sql`${sku}`),
                sql`, `,
              )}]::text[]))`,
            ),
          );
      });
      const eligible = productsBySku.filter(
        (product) =>
          product.marketplace &&
          (product.variants.length
            ? product.variants.some((variant) => variant.stock > 0)
            : product.stock > 0),
      );
      for (const subscription of due) {
        let failure: string | null = null;
        let cursor = subscription.cursor;
        try {
          const next = eligible.findIndex((product) => product.sku > (subscription.cursor ?? ''));
          const start = next < 0 ? 0 : next;
          const ordered = eligible.slice(start, start + 5);
          if (ordered.length < 5 && start > 0) {
            ordered.push(...eligible.slice(0, Math.min(start, 5 - ordered.length)));
          }

          if (!ordered.length) {
            await updateSubscription(subscription, { failure: null, cursor });
            continue;
          }

          const config = await assertAssistantAccess(subscription.userId, 'loja-pronta');
          const access = await readShopeeAccess(subscription.userId, config);
          if (!canPrepareSupplierFeed(subscription.userId, access.shopId)) {
            throw new Error('Store outside the supplier publication pilot.');
          }

          const applicationId = shopeeApplicationId(config);
          const subscriptionScope = and(
            eq(supplierFeedSubscriptions.userId, subscription.userId),
            eq(supplierFeedSubscriptions.supplierId, source.id),
            eq(supplierFeedSubscriptions.refreshId, subscription.refreshId),
          );
          // Conferido com a trava da conexão antes de cada envio e de novo antes de gravar.
          const allowed = async (connection: Pick<typeof db, 'select'>) => {
            const [account] = await assistantAccount(
              connection,
              subscription.userId,
              'loja-pronta',
            );
            if (!account || !canUseShopee(config, subscription.userId, account.role)) {
              return false;
            }

            const [current] = await connection
              .select({ refreshId: supplierFeedSubscriptions.refreshId })
              .from(supplierFeedSubscriptions)
              .where(subscriptionScope);
            return Boolean(current);
          };
          const send = guardShopeeWrites(subscription.userId, config, access, fetch, allowed);
          const mappings = await executor
            .select({
              sku: supplierPublicationMappings.sku,
              payload: supplierPublicationMappings.payload,
              confirmedBy: supplierPublicationMappings.confirmedBy,
              version: sql<string>`${supplierPublicationMappings.confirmedAt}::text`,
            })
            .from(supplierPublicationMappings)
            .where(
              and(
                eq(supplierPublicationMappings.userId, subscription.userId),
                eq(supplierPublicationMappings.supplierId, source.id),
                eq(supplierPublicationMappings.applicationId, applicationId),
                eq(supplierPublicationMappings.shopId, access.shopId),
                inArray(
                  supplierPublicationMappings.sku,
                  ordered.map((product) => product.sku),
                ),
              ),
            );
          const bySku = new Map(mappings.map((row) => [row.sku, row]));
          for (const product of ordered) {
            cursor = product.sku;
            try {
              const previous = bySku.get(product.sku);
              const old = publicationPayloadSchema.safeParse(previous?.payload);
              const payload = await prepare(
                config,
                access,
                product,
                source.imageHosts,
                send,
                old.success ? old.data : undefined,
              );
              const saved = await executor.transaction(async (tx) => {
                const [connection] = await tx
                  .select({ id: shopeeConnections.authorizationId })
                  .from(shopeeConnections)
                  .where(
                    and(
                      shopeeConnectionFor(subscription.userId, applicationId),
                      isNull(shopeeConnections.revokedAt),
                      eq(shopeeConnections.shopId, access.shopId),
                      eq(shopeeConnections.authorizationId, access.authorizationId),
                    ),
                  )
                  .for('share');
                if (!connection || !(await allowed(tx))) {
                  return false;
                }

                const [currentSubscription] = await tx
                  .select({ id: supplierFeedSubscriptions.refreshId })
                  .from(supplierFeedSubscriptions)
                  .where(subscriptionScope)
                  .for('share');
                if (!currentSubscription) {
                  return false;
                }

                const [catalog] = await tx
                  .select()
                  .from(supplierCatalog)
                  .where(
                    and(
                      eq(supplierCatalog.supplierId, source.id),
                      eq(supplierCatalog.sku, product.sku),
                    ),
                  )
                  .for('share');
                if (!catalog || !isDeepStrictEqual(catalog.product, product)) {
                  return false;
                }

                const [mapping] = await tx
                  .insert(supplierPublicationMappings)
                  .values({
                    userId: subscription.userId,
                    shopId: access.shopId,
                    applicationId,
                    supplierId: source.id,
                    sku: product.sku,
                    payload,
                    confirmedBy: subscription.userId,
                  })
                  .onConflictDoUpdate({
                    target: [
                      supplierPublicationMappings.userId,
                      supplierPublicationMappings.supplierId,
                      supplierPublicationMappings.sku,
                      supplierPublicationMappings.shopId,
                      supplierPublicationMappings.applicationId,
                    ],
                    set: { payload, confirmedAt: new Date(), confirmedBy: subscription.userId },
                    setWhere: previous
                      ? sql`${supplierPublicationMappings.confirmedAt} = ${previous.version}::timestamptz
                          and ${supplierPublicationMappings.confirmedBy} = ${previous.confirmedBy}
                          and ${supplierPublicationMappings.payload} = ${JSON.stringify(previous.payload)}::jsonb`
                      : sql`false`,
                  })
                  .returning({ sku: supplierPublicationMappings.sku });
                return Boolean(mapping);
              });
              if (!saved) {
                failure = 'product-unavailable';
              }
            } catch {
              failure = 'product-unavailable';
            }
          }
        } catch {
          failure = 'preparation-unavailable';
        }
        await updateSubscription(subscription, { failure, cursor });
      }
    } catch (error) {
      console.error('[supplier] Catalog refresh failed.', {
        supplierId: source.id,
        errorKind: error instanceof Error ? error.name : typeof error,
      });
      if (acquired) {
        for (const subscription of due) {
          await executor
            .update(supplierFeedSubscriptions)
            .set({ updatedAt: new Date(), failure: 'feed-unavailable' })
            .where(
              and(
                eq(supplierFeedSubscriptions.userId, subscription.userId),
                eq(supplierFeedSubscriptions.supplierId, source.id),
                eq(supplierFeedSubscriptions.refreshId, subscription.refreshId),
              ),
            );
        }
      }
    } finally {
      try {
        if (acquired) {
          const unlock = await client.query<{ unlocked: boolean }>(
            'select pg_advisory_unlock(hashtext($1)) as unlocked',
            [key],
          );
          discard = unlock.rows[0]?.unlocked !== true;
        }
      } catch {
        // A failed unlock leaves ownership uncertain; discard rather than reuse the connection.
        discard = true;
      } finally {
        client.release(discard);
      }
    }
  }
}
