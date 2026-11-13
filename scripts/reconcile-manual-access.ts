import { DatabaseError, Pool } from 'pg';

/** Find dated, active, non-revoked purchases only for the account and product under review. */
const terms = `WITH terms AS MATERIALIZED (
  SELECT g.user_id, g.product, greatest(hotmart.expires_at, historical.expires_at) AS expires_at
  FROM manual_product_grants g
  LEFT JOIN LATERAL (
    SELECT max(p.expires_at) AS expires_at
    FROM hotmart_purchases p
    JOIN hotmart_product_mappings m ON m.product_ucode = p.product_ucode AND m.access = g.product
    WHERE p.user_id = g.user_id AND p.active AND p.purchased_at <= statement_timestamp()
      AND NOT EXISTS (
        SELECT 1 FROM hotmart_purchase_access_revocations r
        WHERE r.transaction = p.transaction AND r.product = g.product
      )
  ) hotmart ON true
  LEFT JOIN LATERAL (
    SELECT max(h.expires_at) AS expires_at
    FROM historical_sll_purchases h
    WHERE g.product = 'sll' AND h.user_id = g.user_id
      AND h.active AND h.revoked_at IS NULL AND h.purchased_at <= statement_timestamp()
  ) historical ON true
  WHERE g.expires_at IS NULL
)`;

type Counts = {
  undated: number;
  backed_by_purchase: number;
  expired_by_purchase: number;
  needs_review: number;
};

const counts = `count(*)::int AS undated,
  count(expires_at)::int AS backed_by_purchase,
  count(*) FILTER (WHERE expires_at <= statement_timestamp())::int AS expired_by_purchase,
  count(*) FILTER (WHERE expires_at IS NULL)::int AS needs_review`;

/** Preview by default. A rerun cannot extend a dated grant or restore a removed one. */
export async function reconcileManualAccess(pool: Pool, apply = false) {
  if (!apply) {
    const {
      rows: [before],
    } = await pool.query<Counts>(`${terms} SELECT ${counts} FROM terms`);
    if (!before) {
      throw new Error('Manual access preview did not return counts.');
    }

    return { apply, before, updated: 0, after: { ...before } };
  }

  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    // Use the same lock as purchase imports and administrative access changes.
    await client.query("SET LOCAL lock_timeout = '30s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('hotmart-product-mappings'))");
    const {
      rows: [result],
    } = await client.query<
      Counts & {
        updated: number;
        expired_updated: number;
      }
    >(`${terms}, changed AS (
        UPDATE manual_product_grants g SET expires_at = t.expires_at FROM terms t
        WHERE g.user_id = t.user_id AND g.product = t.product
          AND g.expires_at IS NULL AND t.expires_at IS NOT NULL
        RETURNING g.user_id, g.product, g.expires_at
      ), logged AS (
        INSERT INTO product_access_events (id, target_user_id, product, action, reason, expires_at)
        SELECT gen_random_uuid()::text, user_id, product, 'granted',
          'Prazo da liberação antiga conferido pelos registros de compra; vencimento original preservado', expires_at
        FROM changed RETURNING expires_at
      ) SELECT ${counts},
        (SELECT count(*)::int FROM logged) AS updated,
        (SELECT count(*)::int FROM logged WHERE expires_at <= statement_timestamp()) AS expired_updated
      FROM terms`);
    if (!result) {
      throw new Error('Manual access reconciliation did not return counts.');
    }

    const { updated, expired_updated, ...before } = result;
    const after = {
      undated: before.undated - updated,
      backed_by_purchase: before.backed_by_purchase - updated,
      expired_by_purchase: before.expired_by_purchase - expired_updated,
      needs_review: before.needs_review,
    };
    await client.query('COMMIT');
    return { apply, before, updated, after };
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }

    throw error;
  } finally {
    client.release(discard);
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--apply')) {
    throw new Error('Usage: reconcile-manual-access [--apply]');
  }

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required.');
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 10_000,
  });
  try {
    console.log(
      JSON.stringify(await reconcileManualAccess(pool, args.includes('--apply')), null, 2),
    );
  } catch (error) {
    console.error('[manual-access] Could not reconcile access deadlines.', {
      errorKind: error instanceof Error ? error.name : typeof error,
      databaseCode: error instanceof DatabaseError ? error.code : undefined,
    });
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
