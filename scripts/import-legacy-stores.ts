import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { z } from 'zod';
import {
  normalizeLegacyEmail,
  validateLegacySnapshot,
  type LegacySnapshot,
} from '../src/features/legacy-stores/model';
import { readBoundedFile } from './read-bounded-file';

const SOURCE_PROJECT = 'voslzzgajgatdcrueikw';
const files = {
  customers: ['clientes', 'customers.json'],
  stores: ['lojas', 'stores.json'],
  products: ['produtos_loja', 'products.json'],
  purchases: ['referencias_hotmart', 'purchases.json'],
} as const;
const BATCH_SIZE = 500;
const tableManifest = z.object({
  rows: z.number().int().min(0).max(200_000),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const manifestSchema = z.object({
  project: z.literal(SOURCE_PROJECT),
  exportedAt: z.iso.datetime({ offset: true }),
  tables: z.object({
    clientes: tableManifest,
    lojas: tableManifest,
    produtos_loja: tableManifest,
    referencias_hotmart: tableManifest,
  }),
});

export async function readLegacyImport(directory: string) {
  const manifest = manifestSchema.parse(
    JSON.parse(
      (await readBoundedFile(path.join(directory, 'manifest.json'), 1024 * 1024)).toString('utf8'),
    ),
  );
  const input: Record<string, unknown> = {};
  const digest = createHash('sha256').update(manifest.project);
  let remaining = 256 * 1024 * 1024;
  for (const [key, [table, file]] of Object.entries(files)) {
    const data = await readBoundedFile(
      path.join(directory, file),
      Math.min(remaining, 128 * 1024 * 1024),
    );
    remaining -= data.length;
    const hash = createHash('sha256').update(data).digest('hex');
    if (hash !== manifest.tables[table].sha256) {
      throw new Error(`Checksum mismatch: ${table}`);
    }

    const rows: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
    if (!Array.isArray(rows) || rows.length !== manifest.tables[table].rows) {
      throw new Error(`Row count mismatch: ${table}`);
    }

    input[key] = rows;
    digest.update(hash);
  }
  return { snapshot: validateLegacySnapshot(input), id: digest.digest('hex'), manifest };
}

async function existingAccounts(client: PoolClient, emails: string[]) {
  const { rows } = await client.query<{
    id: string;
    email: string;
    role: string | null;
    banned: boolean | null;
    revoked: boolean;
    has_password: boolean;
  }>(
    `SELECT u.id, lower(trim(u.email)) AS email, u.role, u.banned,
      (EXISTS (SELECT 1 FROM hotmart_purchases hp
        JOIN hotmart_product_mappings m ON m.product_ucode=hp.product_ucode
        WHERE hp.user_id=u.id AND NOT hp.active AND m.access='loja-pronta')
       OR (SELECT e.action FROM product_access_events e WHERE e.target_user_id=u.id
           AND e.product='loja-pronta' ORDER BY e.created_at DESC,e.id DESC LIMIT 1)='revoked') IS TRUE AS revoked,
      EXISTS (SELECT 1 FROM account a WHERE a.user_id=u.id AND a.provider_id='credential'
              AND a.password IS NOT NULL) AS has_password
    FROM "user" u WHERE lower(trim(u.email))=ANY($1::text[])`,
    [emails],
  );
  const byEmail = new Map(rows.map((row) => [row.email, row]));
  if (byEmail.size !== rows.length) {
    throw new Error('Destination has duplicate normalized emails; resolve them before importing.');
  }

  return byEmail;
}

// Bounded JSON batches avoid SQL interpolation and keep product descriptions out of logs.
async function writeRecords(
  client: PoolClient,
  snapshot: LegacySnapshot,
  users: Map<string, { id: string }>,
) {
  const customers = snapshot.customers.map((record) => ({
    record,
    user_id: users.get(normalizeLegacyEmail(record.email))?.id,
  }));
  if (customers.some(({ user_id }) => !user_id)) {
    throw new Error('Imported customer account mapping is incomplete.');
  }

  const operations: [unknown[], string][] = [
    [
      customers,
      `INSERT INTO legacy_customers(id,user_id,record)
      SELECT (x->'record'->>'id')::uuid,x->>'user_id',x->'record' FROM jsonb_array_elements($1::jsonb) x
      ON CONFLICT(id) DO NOTHING`,
    ],
    [
      snapshot.stores,
      `INSERT INTO legacy_stores(id,customer_id,record)
      SELECT (x->>'id')::uuid,(x->>'cliente_id')::uuid,x FROM jsonb_array_elements($1::jsonb) x
      ON CONFLICT(id) DO NOTHING`,
    ],
    [
      snapshot.products,
      `INSERT INTO legacy_store_products(id,store_id,record)
      SELECT (x->>'id')::uuid,(x->>'loja_id')::uuid,x FROM jsonb_array_elements($1::jsonb) x
      ON CONFLICT(id) DO NOTHING`,
    ],
    [
      snapshot.purchases,
      `INSERT INTO legacy_purchase_references(transaction_id,customer_id,store_id,record)
      SELECT x->>'transacao_id',(x->>'cliente_id')::uuid,(x->>'loja_id')::uuid,x
      FROM jsonb_array_elements($1::jsonb) x ON CONFLICT(transaction_id) DO NOTHING`,
    ],
  ];
  for (const [records, sql] of operations) {
    for (let start = 0; start < records.length; start += BATCH_SIZE) {
      await client.query(sql, [JSON.stringify(records.slice(start, start + BATCH_SIZE))]);
    }
  }
}

export async function verifyLegacyRecords(client: PoolClient, snapshot: LegacySnapshot) {
  const tables = [
    ['legacy_customers', "t.id=(x->>'id')::uuid", snapshot.customers],
    [
      'legacy_stores',
      "t.id=(x->>'id')::uuid AND t.customer_id=(x->>'cliente_id')::uuid",
      snapshot.stores,
    ],
    [
      'legacy_store_products',
      "t.id=(x->>'id')::uuid AND t.store_id=(x->>'loja_id')::uuid",
      snapshot.products,
    ],
    [
      'legacy_purchase_references',
      `t.transaction_id=x->>'transacao_id'
      AND t.customer_id IS NOT DISTINCT FROM (x->>'cliente_id')::uuid
      AND t.store_id IS NOT DISTINCT FROM (x->>'loja_id')::uuid`,
      snapshot.purchases,
    ],
  ] as const;
  for (const [table, predicate, records] of tables) {
    for (let start = 0; start < records.length; start += BATCH_SIZE) {
      const batch = records.slice(start, start + BATCH_SIZE);
      // Identifiers come only from the fixed list above, never from the export.
      const {
        rows: [result],
      } = await client.query<{ matched: number }>(
        `SELECT count(*)::int AS matched FROM jsonb_array_elements($1::jsonb) x
         JOIN ${table} t ON ${predicate} AND t.record=x`,
        [JSON.stringify(batch)],
      );
      if (result?.matched !== batch.length) {
        throw new Error(`Imported records differ from source: ${table}`);
      }
    }
  }

  const {
    rows: [result],
  } = await client.query<{ missing: number }>(
    `SELECT count(*)::int AS missing FROM legacy_customers c
     LEFT JOIN "user" u ON u.id=c.user_id
     WHERE c.id=ANY($1::uuid[])
       AND (u.id IS NULL OR lower(trim(u.email)) IS DISTINCT FROM lower(trim(c.record->>'email')))`,
    [snapshot.customers.map(({ id }) => id)],
  );
  if (result?.missing !== 0) {
    throw new Error('Imported customer account mapping is incomplete.');
  }
}

export async function importLegacyStores(
  pool: Pool,
  input: {
    snapshot: LegacySnapshot;
    id: string;
    manifest: Pick<z.infer<typeof manifestSchema>, 'project' | 'exportedAt'>;
  },
  apply: boolean,
) {
  const { snapshot, id, manifest } = input;
  const emails = snapshot.customers.map((row) => normalizeLegacyEmail(row.email));
  const client = await pool.connect();
  let discard = false;
  try {
    if (apply) {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout = '15s'");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('legacy-store-import'))");
    } else {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    }

    await client.query("SET LOCAL TIME ZONE 'UTC'");
    const { rows } = await client.query<{ id: string }>(
      'SELECT id FROM legacy_store_imports WHERE source_project=$1',
      [manifest.project],
    );
    if (rows.length === 1 && rows[0]?.id === id) {
      await verifyLegacyRecords(client, snapshot);
      await client.query('ROLLBACK');
      return { alreadyImported: true, newAccounts: 0, granted: 0, skipped: 0 };
    }

    if (rows.length > 0) {
      throw new Error('A different snapshot was imported already; reconcile changes explicitly.');
    }

    const existing = await existingAccounts(client, emails);
    const missing = snapshot.customers.filter(
      (row) => !existing.has(normalizeLegacyEmail(row.email)),
    );
    const matched = [...existing.values()];
    const protectedAccounts = matched.filter(
      (u) => u.banned || u.revoked || (u.role && u.role !== 'user'),
    ).length;
    console.info(
      JSON.stringify({
        sourceCustomers: snapshot.customers.length,
        sourceStores: snapshot.stores.length,
        sourceProducts: snapshot.products.length,
        sourcePurchases: snapshot.purchases.length,
        newAccounts: missing.length,
        matchedAccounts: existing.size,
        protectedAccounts,
        existingStudentsWithoutPassword: matched.filter(
          (u) => (!u.role || u.role === 'user') && !u.has_password,
        ).length,
        previewOnly: !apply,
      }),
    );
    if (!apply) {
      await client.query('ROLLBACK');
      return {
        alreadyImported: false,
        newAccounts: missing.length,
        granted: 0,
        skipped: protectedAccounts,
      };
    }

    let created = 0;
    for (let start = 0; start < missing.length; start += BATCH_SIZE) {
      const batch = missing.slice(start, start + BATCH_SIZE).map((row) => {
        const email = normalizeLegacyEmail(row.email);
        return { id: randomUUID(), email, name: row.nome?.trim() || email.split('@')[0] };
      });
      const result = await client.query(
        `INSERT INTO "user"(id,name,email,email_verified,must_change_password,role)
         SELECT id,name,email,true,false,'user' FROM jsonb_to_recordset($1::jsonb)
           AS incoming(id text,name text,email text)
         ORDER BY email ON CONFLICT(email) DO NOTHING`,
        [JSON.stringify(batch)],
      );
      created += result.rowCount ?? 0;
    }

    // Trava as contas finais antes de gravar o histórico: trocar o email conflita com essas
    // travas. A importação nunca libera acesso a produto.
    const { rows: bindings } = await client.query<{ id: string; email: string }>(
      'SELECT id, lower(trim(email)) AS email FROM "user" WHERE lower(trim(email))=ANY($1::text[]) ORDER BY id FOR SHARE',
      [emails],
    );
    const accounts = new Map(bindings.map((account) => [account.email, account]));
    if (accounts.size !== bindings.length) {
      throw new Error(
        'Destination has duplicate normalized emails; resolve them before importing.',
      );
    }

    await writeRecords(client, snapshot, accounts);
    await verifyLegacyRecords(client, snapshot);
    await client.query(
      `INSERT INTO legacy_store_imports
      (id,source_project,exported_at,customer_count,store_count,product_count,purchase_count)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [
        id,
        manifest.project,
        manifest.exportedAt,
        snapshot.customers.length,
        snapshot.stores.length,
        snapshot.products.length,
        snapshot.purchases.length,
      ],
    );
    await client.query('COMMIT');
    return { alreadyImported: false, newAccounts: created, granted: 0, skipped: accounts.size };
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
  const directory = args.find((arg) => arg.startsWith('--input='))?.slice('--input='.length);
  if (!directory || args.some((arg) => !arg.startsWith('--input=') && arg !== '--apply')) {
    throw new Error('Usage: import-legacy-stores --input=/private/snapshot [--apply]');
  }

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required.');
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 5000,
  });
  try {
    const input = await readLegacyImport(directory);
    console.info(JSON.stringify(await importLegacyStores(pool, input, args.includes('--apply'))));
  } catch (error) {
    // Never print source rows, credentials, or database error details containing personal data.
    console.error(`Legacy import failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
