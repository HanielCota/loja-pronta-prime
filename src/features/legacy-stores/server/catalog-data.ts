import type { Pool, PoolClient } from 'pg';
import { and, eq, exists, isNull, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import { LEGACY_CATALOG_RUN } from '@/config/legacy-catalog';
import { parsePageNumber } from '@/lib/search-params';
import { legacyRecordHash, type RestoredProduct } from '../recovery';
import {
  recoveredSelectionSchema,
  catalogReviewSchema,
  type CatalogReview,
} from '../catalog-import';
import { readRecoveredLegacyCatalog } from './recovery';
import type { RecoveredPublicationStatus } from '../publication';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import {
  legacyCustomers,
  legacyStoreProducts,
  legacyStores,
  session,
  studentProducts,
  user,
} from '@/server/db/schema';
import { databaseErrorMetadata } from '@/server/db/error';
import { VISIT_MINUTES } from '@/features/staff/visit-window';

type Client = Pick<PoolClient, 'query'>;

export async function catalogTransaction<T>(
  pool: Pick<Pool, 'connect'>,
  work: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
      console.error('[legacy-catalog] Could not roll back catalog write.');
    }

    throw error;
  } finally {
    client.release(discard);
  }
}

export async function hasCurrentCatalogSession(
  client: PoolClient,
  userId: string,
  sessionId: string,
  { allowStaffVisit = true } = {},
) {
  const tx = drizzle(client);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
  const [account] = await tx
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        eq(user.id, userId),
        sql`${user.banned} is not true`,
        eq(user.mustChangePassword, false),
        exists(
          tx
            .select({ id: studentProducts.userId })
            .from(studentProducts)
            .where(
              and(
                eq(studentProducts.userId, userId),
                eq(studentProducts.product, 'loja-pronta'),
                effectiveProductAccess(
                  studentProducts.userId,
                  studentProducts.product,
                  sql`statement_timestamp()`,
                ),
              ),
            ),
        ),
      ),
    )
    .for('share');
  if (!account) {
    return false;
  }

  const [active] = await tx
    .select({ id: session.id })
    .from(session)
    .where(
      and(
        eq(session.id, sessionId),
        eq(session.userId, userId),
        allowStaffVisit
          ? or(
              isNull(session.impersonatedBy),
              sql`${session.createdAt} + make_interval(mins => ${VISIT_MINUTES}) > statement_timestamp() at time zone 'UTC'`,
            )
          : isNull(session.impersonatedBy),
        sql`${session.expiresAt} > statement_timestamp() at time zone 'UTC'`,
      ),
    )
    .for('share');
  return Boolean(active);
}

export function reportCatalogWriteFailure(
  operation: 'import' | 'review' | 'publication-review' | 'publication-confirmation',
  error: unknown,
) {
  console.error('[legacy-catalog] Catalog write failed.', {
    operation,
    ...databaseErrorMetadata(error),
  });
}
const recoveredStoreId = z.guid();

export async function recoveredStores(client: Client, userId: string, storeId?: string) {
  if (storeId !== undefined && !recoveredStoreId.safeParse(storeId).success) {
    return [];
  }

  const { rows } = await client.query<{
    id: string;
    name: string;
    available: number;
    imported: number;
  }>(
    `SELECT s.id,coalesce(nullif(s.record->>'nome',''),nullif(s.record->>'shopee_nome',''),'Loja anterior') name,
      count(*)::int available,count(i.id)::int imported
    FROM legacy_stores s JOIN legacy_customers c ON c.id=s.customer_id AND c.user_id=$1
    JOIN legacy_store_products p ON p.store_id=s.id
    JOIN legacy_product_recoveries r ON r.product_id=p.id AND r.store_id=s.id AND r.user_id=$1 AND r.run_id=$2 AND r.status='recovered'
    JOIN legacy_catalog_recovery_runs run ON run.id=r.run_id AND run.applied_at IS NOT NULL
    LEFT JOIN legacy_catalog_imports i ON i.user_id=$1 AND i.product_id=p.id AND i.run_id=r.run_id
    WHERE ($3::uuid IS NULL OR s.id=$3::uuid)
    GROUP BY s.id ORDER BY s.id`,
    [userId, LEGACY_CATALOG_RUN, storeId ?? null],
  );
  return rows;
}

export async function recoveredStore(client: Client, userId: string, storeId: string) {
  const [store] = await recoveredStores(client, userId, storeId);
  return store;
}

export async function importedProducts(client: Client, userId: string, page = 1, storeId?: string) {
  if (storeId !== undefined && !z.guid().safeParse(storeId).success) {
    return [];
  }

  const { rows } = await client.query<{
    id: string;
    product_id: string;
    store_id: string;
    source_hash: string;
    original: unknown;
    product: RestoredProduct;
    revision: number;
    publication_status: RecoveredPublicationStatus | null;
  }>(
    `SELECT i.id,i.product_id,i.store_id,i.source_hash,p.record original,i.product,i.revision,q.status publication_status
    FROM legacy_catalog_imports i JOIN legacy_store_products p ON p.id=i.product_id AND p.store_id=i.store_id
    JOIN legacy_stores s ON s.id=p.store_id JOIN legacy_customers c ON c.id=s.customer_id AND c.user_id=$1
    JOIN legacy_product_recoveries r ON r.run_id=i.run_id AND r.product_id=i.product_id AND r.user_id=$1 AND r.status='recovered'
    JOIN legacy_catalog_recovery_runs run ON run.id=i.run_id AND run.applied_at IS NOT NULL
    LEFT JOIN legacy_catalog_publications q ON q.import_id=i.id AND q.user_id=$1
    WHERE i.user_id=$1 AND i.run_id=$2 AND ($4::uuid IS NULL OR i.store_id=$4::uuid)
    ORDER BY i.product_id LIMIT 30 OFFSET $3`,
    [userId, LEGACY_CATALOG_RUN, (parsePageNumber(String(page)) - 1) * 30, storeId ?? null],
  );
  return rows.filter((row) => legacyRecordHash(row.original) === row.source_hash);
}

export async function importedProduct(
  client: Client,
  userId: string,
  productId: string,
  { lockSource = false } = {},
) {
  if (!z.guid().safeParse(productId).success) {
    return null;
  }

  const {
    rows: [row],
  } = await client.query<{
    id: string;
    product_id: string;
    store_id: string;
    source_hash: string;
    original: unknown;
    product: RestoredProduct;
    revision: number;
  }>(
    `SELECT i.id,i.product_id,i.store_id,i.source_hash,p.record original,i.product,i.revision
    FROM legacy_catalog_imports i JOIN legacy_store_products p ON p.id=i.product_id AND p.store_id=i.store_id
    JOIN legacy_stores s ON s.id=p.store_id JOIN legacy_customers c ON c.id=s.customer_id AND c.user_id=$1
    JOIN legacy_product_recoveries r ON r.run_id=i.run_id AND r.product_id=i.product_id AND r.user_id=$1 AND r.status='recovered'
    JOIN legacy_catalog_recovery_runs run ON run.id=i.run_id AND run.applied_at IS NOT NULL
    WHERE i.user_id=$1 AND i.run_id=$2 AND i.product_id=$3::uuid
    ${lockSource ? 'FOR SHARE OF p,s,c,r,run' : ''}`,
    [userId, LEGACY_CATALOG_RUN, productId],
  );
  return row && legacyRecordHash(row.original) === row.source_hash ? row : null;
}

/** Com `sessionId`, confere sessão viva e acesso à Loja Pronta na mesma consulta: a imagem é privada. */
export async function recoveredProduct(
  client: Pool | PoolClient,
  userId: string,
  productId: string,
  sessionId?: string,
) {
  if (!z.guid().safeParse(productId).success) {
    return null;
  }

  const database = drizzle(client);
  const now = sql`statement_timestamp()`;
  const utcNow = sql`${now} at time zone 'UTC'`;
  const currentAccess = database
    .select({ id: session.id })
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .innerJoin(
      studentProducts,
      and(eq(studentProducts.userId, user.id), eq(studentProducts.product, 'loja-pronta')),
    )
    .where(
      and(
        eq(session.id, sessionId ?? ''),
        eq(session.userId, userId),
        sql`${session.expiresAt} > ${utcNow}`,
        sql`${user.banned} is not true`,
        eq(user.mustChangePassword, false),
        or(
          isNull(session.impersonatedBy),
          sql`${session.createdAt} + make_interval(mins => ${VISIT_MINUTES}) > ${utcNow}`,
        ),
        effectiveProductAccess(studentProducts.userId, studentProducts.product, now),
      ),
    );
  const [scope] = await database
    .select({ storeId: legacyStoreProducts.storeId })
    .from(legacyStoreProducts)
    .innerJoin(legacyStores, eq(legacyStores.id, legacyStoreProducts.storeId))
    .innerJoin(legacyCustomers, eq(legacyCustomers.id, legacyStores.customerId))
    .where(
      and(
        eq(legacyStoreProducts.id, productId),
        eq(legacyCustomers.userId, userId),
        sessionId === undefined ? undefined : exists(currentAccess),
      ),
    );
  if (!scope) {
    return null;
  }

  const [row] = await readRecoveredLegacyCatalog(client, userId, scope.storeId, {
    runId: LEGACY_CATALOG_RUN,
    productIds: [productId],
    recoveredOnly: true,
  });
  return row?.status === 'recovered' ? row.product : null;
}

export async function importRecoveredProducts(
  pool: Pick<Pool, 'connect'>,
  userId: string,
  input: unknown,
  sessionId?: string,
) {
  const parsed = recoveredSelectionSchema.parse(input);
  return catalogTransaction(pool, async (client) => {
    if (sessionId !== undefined && !(await hasCurrentCatalogSession(client, userId, sessionId))) {
      return null;
    }

    const rows = await readRecoveredLegacyCatalog(client, userId, parsed.storeId, {
      runId: LEGACY_CATALOG_RUN,
      productIds: parsed.productIds,
      recoveredOnly: true,
      lock: true,
    });
    if (
      rows.length !== parsed.productIds.length ||
      rows.some((row) => row.status !== 'recovered' || !row.product)
    ) {
      throw new Error('Recovered products are unavailable for this account.');
    }

    const payload = rows.map((row) => ({
      productId: row.id,
      sourceHash: row.sourceHash,
      product: row.product,
    }));
    const saved = await client.query(
      `INSERT INTO legacy_catalog_imports(user_id,run_id,product_id,store_id,source_hash,product)
      SELECT $1,$2,p.id,p.store_id,x->>'sourceHash',x->'product' FROM jsonb_array_elements($3::jsonb) x
      JOIN legacy_store_products p ON p.id=(x->>'productId')::uuid
      JOIN legacy_stores s ON s.id=p.store_id JOIN legacy_customers c ON c.id=s.customer_id AND c.user_id=$1
      JOIN legacy_product_recoveries r ON r.run_id=$2 AND r.product_id=p.id AND r.user_id=$1 AND r.status='recovered' AND r.source_hash=x->>'sourceHash'
      ON CONFLICT (user_id,product_id) DO NOTHING RETURNING product_id`,
      [userId, LEGACY_CATALOG_RUN, JSON.stringify(payload)],
    );
    return saved.rowCount ?? 0;
  });
}

export async function reviewImportedProduct(
  pool: Pick<Pool, 'connect'>,
  userId: string,
  input: unknown,
) {
  return saveImportedProductReview(pool, userId, catalogReviewSchema.parse(input));
}

export async function saveImportedProductReview(
  pool: Pick<Pool, 'connect'>,
  userId: string,
  parsed: CatalogReview,
  sessionId?: string,
) {
  return catalogTransaction(pool, async (client) => {
    if (sessionId !== undefined && !(await hasCurrentCatalogSession(client, userId, sessionId))) {
      return null;
    }

    await client.query(
      'SELECT id FROM legacy_catalog_imports WHERE user_id=$1 AND product_id=$2::uuid FOR UPDATE',
      [userId, parsed.productId],
    );
    return updateImportedProduct(client, userId, parsed);
  });
}

async function updateImportedProduct(client: Client, userId: string, parsed: CatalogReview) {
  const row = await importedProduct(client, userId, parsed.productId, { lockSource: true });
  if (!row || row.revision !== parsed.revision) {
    return false;
  }

  const saved = await client.query(
    `UPDATE legacy_catalog_imports i SET product=i.product || $4::jsonb,revision=revision+1,updated_at=statement_timestamp()
    FROM legacy_store_products p JOIN legacy_stores s ON s.id=p.store_id JOIN legacy_customers c ON c.id=s.customer_id
    WHERE i.user_id=$1 AND c.user_id=$1 AND i.product_id=$2::uuid AND i.run_id=$3 AND i.revision=$5
      AND i.revision < 2147483647
      AND p.id=i.product_id AND p.store_id=i.store_id AND p.record=$6::jsonb
      AND EXISTS (SELECT 1 FROM legacy_product_recoveries r JOIN legacy_catalog_recovery_runs run ON run.id=r.run_id
        WHERE r.run_id=i.run_id AND r.product_id=i.product_id AND r.store_id=i.store_id AND r.user_id=$1
          AND r.status='recovered' AND r.source_hash=i.source_hash AND run.applied_at IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM legacy_catalog_publications q WHERE q.import_id=i.id AND q.status in ('pending','preparing','sending','unknown','published')) RETURNING i.id`,
    [
      userId,
      parsed.productId,
      LEGACY_CATALOG_RUN,
      JSON.stringify({
        title: parsed.title,
        description: parsed.description,
        priceCents: parsed.price,
      }),
      parsed.revision,
      JSON.stringify(row.original),
    ],
  );
  return saved.rowCount === 1;
}
