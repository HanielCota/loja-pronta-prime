import { createHash } from 'node:crypto';
import path from 'node:path';
import { DatabaseError, Pool, type PoolClient } from 'pg';
import { z } from 'zod';
import { purchaseExpiresAt } from '../src/features/products/access-term';
import { readBoundedFile } from './read-bounded-file';

const purchaseSchema = z
  .object({
    sourceRow: z.number().int().min(2),
    transaction: z.string().regex(/^HP[A-Za-z0-9]{1,198}$/),
    email: z.email().max(254),
    name: z.string().min(1).max(200),
    sourceProductId: z.enum(['3454404', '5398231', '5398081']),
    product: z.literal('sll'),
    purchasedAt: z.iso.datetime(),
    confirmedAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    eligibility: z.enum(['eligible', 'expired']),
  })
  .strict();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const MAX_PURCHASES = 100_000;
const manifestSchema = z.object({
  formatVersion: z.union([z.literal(1), z.literal(2)]).default(1),
  sourceSha256: digest,
  preparedSha256: digest.optional(),
  reportUtcOffset: z.literal('-03:00'),
  preparedPurchases: z.number().int().min(1).max(MAX_PURCHASES),
});
export type SalesHistoryInput = {
  sourceSha256: string;
  preparedSha256: string;
  purchases: z.infer<typeof purchaseSchema>[];
};

export async function readSalesHistory(directory: string): Promise<SalesHistoryInput> {
  const manifest = manifestSchema.parse(
    JSON.parse(
      (await readBoundedFile(path.join(directory, 'manifest.json'), 1024 * 1024)).toString('utf8'),
    ),
  );
  const content = await readBoundedFile(path.join(directory, 'purchases.json'), 128 * 1024 * 1024);
  const preparedSha256 = createHash('sha256').update(content).digest('hex');
  if (
    (manifest.formatVersion === 2 || manifest.preparedSha256 !== undefined) &&
    manifest.preparedSha256 !== preparedSha256
  ) {
    throw new Error('Prepared fingerprint mismatch.');
  }

  const purchases = z
    .array(purchaseSchema)
    .min(1)
    .max(MAX_PURCHASES)
    .parse(JSON.parse(content.toString('utf8')));
  const transactions = new Set<string>();
  for (const p of purchases) {
    const purchasedAt = new Date(p.purchasedAt);
    const confirmedAt = Date.parse(p.confirmedAt);
    if (
      transactions.has(p.transaction) ||
      p.email !== p.email.trim().toLowerCase() ||
      !Number.isFinite(purchasedAt.getTime()) ||
      !Number.isFinite(confirmedAt) ||
      confirmedAt < purchasedAt.getTime() ||
      purchaseExpiresAt(purchasedAt).toISOString() !== p.expiresAt
    ) {
      throw new Error('Inconsistent prepared purchase.');
    }

    transactions.add(p.transaction);
  }

  if (purchases.length !== manifest.preparedPurchases) {
    throw new Error('Prepared count mismatch.');
  }

  return {
    sourceSha256: manifest.sourceSha256,
    preparedSha256,
    purchases,
  };
}

/** Preview by default. One atomic import never overwrites purchases, credentials or grants. */
export async function importSalesHistory(pool: Pool, input: SalesHistoryInput, apply = false) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query(apply ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ');
    await client.query("SET LOCAL lock_timeout = '30s'");
    if (await hasSalesImportReceipt(client, input)) {
      await client.query('ROLLBACK');
      return { alreadyImported: true };
    }

    await stagePurchases(client, input.purchases);
    if (apply) {
      // Stage source rows before taking the mapping lock shared with live access changes.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('hotmart-product-mappings'))");
      if (await hasSalesImportReceipt(client, input)) {
        await client.query('ROLLBACK');
        return { alreadyImported: true };
      }
    }

    // Keep the locked account IDs for subsequent writes, including after an email edit.
    await client.query(`CREATE TEMP TABLE sales_import_accounts ON COMMIT DROP AS
      SELECT id, lower(btrim(email)) AS email, role, banned FROM "user"
      WHERE lower(btrim(email)) IN (SELECT email FROM sales_import_rows)
      ORDER BY id ${apply ? 'FOR NO KEY UPDATE' : ''}`);
    const duplicates = await client.query(`SELECT 1 FROM sales_import_accounts
      GROUP BY email HAVING count(*) > 1 LIMIT 1`);
    if (duplicates.rows.length > 0) {
      throw new Error('Destination contains ambiguous normalized emails.');
    }

    await client.query(`CREATE TEMP TABLE sales_import_candidates ON COMMIT DROP AS
      SELECT r.*, u.id AS user_id FROM sales_import_rows r
      LEFT JOIN sales_import_accounts u ON u.email=r.email
      WHERE NOT EXISTS (SELECT 1 FROM hotmart_purchases p WHERE p.transaction=r.transaction)
        AND NOT EXISTS (SELECT 1 FROM historical_sll_purchases h WHERE h.transaction=r.transaction)
        AND (u.id IS NULL OR (coalesce(u.role,'user')='user' AND NOT coalesce(u.banned,false)))
        AND NOT EXISTS (SELECT 1 FROM product_access_events e WHERE e.target_user_id=u.id
          AND e.product='sll' AND e.action='revoked'
          AND e.created_at AT TIME ZONE 'UTC' >= r.purchased_at)`);
    const {
      rows: [counts],
    } = await client.query<{
      source_purchases: number;
      candidate_purchases: number;
      unexpired_purchases: number;
      eligible_emails: number;
      new_accounts: number;
    }>(`SELECT
      (SELECT count(*)::int FROM sales_import_rows) AS source_purchases,
      count(*)::int AS candidate_purchases,
      count(*) FILTER (WHERE purchased_at <= statement_timestamp() AND expires_at > statement_timestamp())::int AS unexpired_purchases,
      count(DISTINCT email) FILTER (WHERE purchased_at <= statement_timestamp() AND expires_at > statement_timestamp())::int AS eligible_emails,
      count(DISTINCT email) FILTER (WHERE user_id IS NULL AND purchased_at <= statement_timestamp() AND expires_at > statement_timestamp())::int AS new_accounts
      FROM sales_import_candidates`);
    if (!counts) {
      throw new Error('Could not summarize the sales import.');
    }

    const { new_accounts: newAccounts, ...summary } = counts;
    const preview = { ...summary, newAccounts, storeGrants: 0 };
    if (!apply) {
      await client.query('ROLLBACK');
      return { applied: false, ...preview };
    }
    await client.query(
      'INSERT INTO sales_history_imports(source_sha256,prepared_sha256) VALUES($1,$2)',
      [input.sourceSha256, input.preparedSha256],
    );
    const created = await client.query(`WITH created AS (
      INSERT INTO "user" (id,email,name,role,email_verified,must_change_password,updated_at)
      SELECT gen_random_uuid()::text, email, name, 'user', true, false, statement_timestamp() AT TIME ZONE 'UTC'
      FROM (
        SELECT DISTINCT ON (email) email,name FROM sales_import_candidates
        WHERE user_id IS NULL AND purchased_at <= statement_timestamp() AND expires_at > statement_timestamp()
        ORDER BY email,purchased_at DESC,transaction
      ) eligible
      RETURNING id,email,role,banned
    ) INSERT INTO sales_import_accounts (id,email,role,banned)
      SELECT id,email,role,banned FROM created`);
    // A concurrent email conflict rolls back the import so a retry can lock and review that account.
    await client.query(
      `INSERT INTO historical_sll_purchases
      (transaction,source_sha256,source_product_id,buyer_email,user_id,purchased_at,expires_at)
      SELECT r.transaction,$1,r.product_id,r.email,u.id,r.purchased_at,r.expires_at
      FROM sales_import_candidates r LEFT JOIN sales_import_accounts u ON u.email=r.email
      ON CONFLICT(transaction) DO NOTHING`,
      [input.sourceSha256],
    );
    const {
      rows: [granted],
    } = await client.query<{ memberships: number }>(
      `WITH eligible AS MATERIALIZED (
        SELECT DISTINCT h.user_id FROM historical_sll_purchases h
        WHERE h.source_sha256=$1 AND h.user_id IS NOT NULL AND h.active AND h.revoked_at IS NULL
          AND h.purchased_at <= statement_timestamp() AND h.expires_at > statement_timestamp()
      ), memberships AS (
        INSERT INTO student_products(user_id,product)
        SELECT user_id,'sll' FROM eligible ON CONFLICT DO NOTHING RETURNING user_id
      ), audit AS (
        INSERT INTO product_access_events(id,target_user_id,product,action,reason)
        SELECT 'sales-history:' || $1 || ':' || user_id,user_id,'sll','granted',$2
        FROM eligible ON CONFLICT DO NOTHING
      ) SELECT count(*)::int AS memberships FROM memberships`,
      [input.sourceSha256, `Historical SLL import ${input.sourceSha256}`],
    );
    if (!granted) {
      throw new Error('Could not summarize the imported memberships.');
    }

    await client.query('COMMIT');
    return {
      applied: true,
      ...preview,
      newAccounts: created.rowCount ?? 0,
      newMemberships: granted.memberships,
    };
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

async function hasSalesImportReceipt(client: PoolClient, input: SalesHistoryInput) {
  const {
    rows: [receipt],
  } = await client.query<{ prepared_sha256: string }>(
    'SELECT prepared_sha256 FROM sales_history_imports WHERE source_sha256=$1',
    [input.sourceSha256],
  );
  if (receipt && receipt.prepared_sha256 !== input.preparedSha256) {
    throw new Error('Source already imported with different prepared content.');
  }

  return receipt !== undefined;
}

async function stagePurchases(client: PoolClient, purchases: SalesHistoryInput['purchases']) {
  await client.query(`CREATE TEMP TABLE sales_import_rows (
    transaction text primary key, email text not null, name text not null,
    product_id text not null, purchased_at timestamptz not null, expires_at timestamptz not null
  ) ON COMMIT DROP`);
  for (let offset = 0; offset < purchases.length; offset += 1_000) {
    const rows = purchases.slice(offset, offset + 1_000).map((p) => ({
      transaction: p.transaction,
      email: p.email,
      name: p.name,
      product_id: p.sourceProductId,
      purchased_at: p.purchasedAt,
      expires_at: p.expiresAt,
    }));
    await client.query(
      `INSERT INTO sales_import_rows SELECT * FROM jsonb_to_recordset($1::jsonb)
      AS x(transaction text,email text,name text,product_id text,purchased_at timestamptz,expires_at timestamptz)`,
      [JSON.stringify(rows)],
    );
  }

  await client.query('ANALYZE sales_import_rows');
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const directory = args.find((a) => a.startsWith('--input='))?.slice(8);
  if (!directory || args.some((a) => !a.startsWith('--input=') && a !== '--apply')) {
    throw new Error('Usage: import-sales-history --input=/private/prepared-directory [--apply]');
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
    console.info(
      JSON.stringify(
        await importSalesHistory(pool, await readSalesHistory(directory), args.includes('--apply')),
      ),
    );
  } catch (error) {
    console.error('[sales-import] Could not import historical sales.', {
      errorKind: error instanceof Error ? error.name : typeof error,
      databaseCode: error instanceof DatabaseError ? error.code : undefined,
    });
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
