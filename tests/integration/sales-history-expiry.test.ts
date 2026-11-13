import { afterAll, expect, mock, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import * as s from '@/server/db/schema';
import {
  importSalesHistory,
  readSalesHistory,
  type SalesHistoryInput,
} from '../../scripts/import-sales-history';
import { purchaseExpiresAt } from '@/features/products/access-term';
import { getStudentProducts, requireProductAction } from '@/features/products/server/access';
import { rejectionMessage } from '../support/rejection';

mock.module('next/cache', () => ({ revalidateTag: () => {}, revalidatePath: () => {} }));
mock.module('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
let currentUser = '';
mock.module('@/features/auth/server/session', () => ({
  // Sem visita da equipe ("Entrar como aluna"): a sessão é da própria pessoa.
  getVisit: async () => null,
  invalidateSessionRead: async () => {},
  getActiveSession: async () => ({ user: { id: currentUser } }),
  needsFirstPassword: () => false,
}));
const { processHotmartEvent } = await import('@/features/hotmart/server/process-event');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const users: string[] = [],
  codes: string[] = [],
  sources: string[] = [];
const digest = () => createHash('sha256').update(randomUUID()).digest('hex');
async function account(extra: { banned?: boolean; role?: string } = {}) {
  const id = randomUUID();
  users.push(id);
  await db.insert(s.user).values({
    id,
    name: 'Existing student',
    email: `${id}@example.invalid`,
    mustChangePassword: false,
    ...extra,
  });
  return { id, email: `${id}@example.invalid` };
}
function input(emails: string[], daysAgo = 30): SalesHistoryInput {
  const sourceSha256 = digest();
  sources.push(sourceSha256);
  return {
    sourceSha256,
    preparedSha256: digest(),
    purchases: emails.map((email, index) => {
      const purchasedAt = new Date(Date.now() - daysAgo * 86400000);
      return {
        sourceRow: index + 2,
        transaction: `HP${Date.now()}${index}${Math.floor(Math.random() * 1000000)}`,
        email,
        name: 'Imported student',
        sourceProductId: '3454404',
        product: 'sll',
        purchasedAt: purchasedAt.toISOString(),
        confirmedAt: purchasedAt.toISOString(),
        expiresAt: purchaseExpiresAt(purchasedAt).toISOString(),
        eligibility: 'eligible',
      };
    }),
  };
}
const notification = (
  email: string,
  transaction: string,
  code: string,
  kind: string,
  orderDate?: number,
) => ({
  id: randomUUID(),
  event: kind,
  version: '2.0.0',
  creation_date: Date.now(),
  data: {
    buyer: { email },
    product: { ucode: code, id: 3454404 },
    purchase: { transaction, ...(orderDate ? { order_date: orderDate } : {}) },
  },
});
afterAll(async () => {
  for (const source of sources) {
    const rows = await pool.query<{ user_id: string }>(
      'DELETE FROM historical_sll_purchases WHERE source_sha256=$1 RETURNING user_id',
      [source],
    );
    users.push(...rows.rows.flatMap((row) => (row.user_id ? [row.user_id] : [])));
    await pool.query('DELETE FROM sales_history_imports WHERE source_sha256=$1', [source]);
  }
  await pool.query('DELETE FROM hotmart_events WHERE product_ucode=ANY($1::text[])', [codes]);
  await pool.query('DELETE FROM hotmart_purchases WHERE product_ucode=ANY($1::text[])', [codes]);
  await pool.query('DELETE FROM hotmart_product_mappings WHERE product_ucode=ANY($1::text[])', [
    codes,
  ]);
  await pool.query('DELETE FROM "user" WHERE id=ANY($1::text[])', [users]);
  await pool.end();
  await db.$client.end();
});

test('preview is read-only; application creates only valid SLL memberships and is idempotent', async () => {
  const email = `${randomUUID()}@example.invalid`;
  const batch = input([email]);
  expect(await importSalesHistory(pool, batch)).toMatchObject({
    applied: false,
    newAccounts: 1,
    storeGrants: 0,
  });
  expect((await pool.query('SELECT id FROM "user" WHERE email=$1', [email])).rowCount).toBe(0);
  expect(await importSalesHistory(pool, batch, true)).toMatchObject({
    applied: true,
    newMemberships: 1,
  });
  const importedAccount = await db.query.user.findFirst({ where: eq(s.user.email, email) });
  expect(importedAccount).toMatchObject({ mustChangePassword: false, role: 'user' });
  currentUser = importedAccount!.id;
  expect((await getStudentProducts(currentUser)).products).toEqual(['sll']);
  expect(await requireProductAction('sll')).toHaveProperty('userId', currentUser);
  expect(await rejectionMessage(requireProductAction('loja-pronta'))).toContain('redirect:/');
  expect(await importSalesHistory(pool, batch, true)).toEqual({ alreadyImported: true });
  await pool.query('UPDATE historical_sll_purchases SET expires_at=now() WHERE source_sha256=$1', [
    batch.sourceSha256,
  ]);
  expect((await getStudentProducts(currentUser)).products).toEqual([]);
  expect(await rejectionMessage(requireProductAction('sll'))).toContain('redirect:/');
  expect(
    (await pool.query('SELECT 1 FROM student_products WHERE user_id=$1', [currentUser])).rowCount,
  ).toBe(1);
});

test('expired purchases create no accounts; roles, bans, revocations and existing credentials are preserved', async () => {
  const normal = await account(),
    banned = await account({ banned: true }),
    admin = await account({ role: 'admin' }),
    revoked = await account();
  await db.insert(s.account).values({
    id: randomUUID(),
    accountId: normal.id,
    providerId: 'credential',
    userId: normal.id,
    password: 'unchanged-personal-hash',
    updatedAt: new Date(),
  });
  await db.insert(s.manualProductGrants).values({ userId: normal.id, product: 'loja-pronta' });
  await db.insert(s.studentProducts).values({ userId: normal.id, product: 'loja-pronta' });
  await db.insert(s.productAccessEvents).values({
    id: randomUUID(),
    targetUserId: revoked.id,
    product: 'sll',
    action: 'revoked',
    reason: 'Existing decision',
  });
  const expiredEmail = `${randomUUID()}@example.invalid`;
  const expired = input([expiredEmail], 500);
  expect(await importSalesHistory(pool, expired, true)).toMatchObject({
    newAccounts: 0,
    newMemberships: 0,
  });
  expect((await pool.query('SELECT id FROM "user" WHERE email=$1', [expiredEmail])).rowCount).toBe(
    0,
  );
  const batch = input([normal.email, banned.email, admin.email, revoked.email]);
  expect(await importSalesHistory(pool, batch, true)).toMatchObject({
    newAccounts: 0,
    eligible_emails: 1,
  });
  expect((await getStudentProducts(normal.id)).products).toEqual(['sll', 'loja-pronta']);
  for (const id of [banned.id, admin.id, revoked.id])
    expect((await getStudentProducts(id)).products).toEqual([]);
  expect(
    (await db.query.account.findFirst({ where: eq(s.account.userId, normal.id) }))!.password,
  ).toBe('unchanged-personal-hash');
});

test('historical account creation counts distinct emails and breaks purchase timestamp ties by transaction', async () => {
  const email = `${randomUUID()}@example.invalid`;
  const batch = input([email, email]);
  const [first, second] = batch.purchases;
  if (!first || !second) {
    throw new Error('The sales fixture requires two transactions.');
  }

  second.purchasedAt = first.purchasedAt;
  second.confirmedAt = first.confirmedAt;
  second.expiresAt = first.expiresAt;
  first.name = 'Preferred buyer name';
  second.name = 'Other buyer name';
  const suffix = randomUUID().replaceAll('-', '');
  first.transaction = `HP${suffix}1`;
  second.transaction = `HP${suffix}2`;
  batch.purchases.reverse();

  expect(await importSalesHistory(pool, batch)).toMatchObject({
    newAccounts: 1,
    candidate_purchases: 2,
  });
  expect(await importSalesHistory(pool, batch, true)).toMatchObject({
    newAccounts: 1,
    newMemberships: 1,
  });
  expect(await db.query.user.findFirst({ where: eq(s.user.email, email) })).toMatchObject({
    name: first.name,
  });
});

test('historical previews avoid account locks and a concurrent email conflict rolls back the apply', async () => {
  const existing = await account();
  const email = `${randomUUID()}@example.invalid`;
  const batch = input([existing.email, email]);
  const blocker = await pool.connect();
  let pending: ReturnType<typeof importSalesHistory> | undefined;
  try {
    await blocker.query('begin');
    await blocker.query('select id from "user" where id = $1 for update', [existing.id]);
    expect(await importSalesHistory(pool, batch)).toMatchObject({
      applied: false,
      candidate_purchases: 2,
      newAccounts: 1,
    });

    pending = importSalesHistory(pool, batch, true);
    void pending.catch(() => {});
    const deadline = Date.now() + 5_000;
    let waiting = false;
    while (Date.now() < deadline) {
      const result = await db.$client.query(
        "select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query like 'CREATE TEMP TABLE sales_import_accounts%'",
      );
      if (result.rowCount) {
        waiting = true;
        break;
      }

      await Bun.sleep(20);
    }

    expect(waiting).toBe(true);
    const id = randomUUID();
    users.push(id);
    await blocker.query(
      `insert into "user" (id, name, email, role) values ($1, 'Concurrent administrator', $2, 'admin')`,
      [id, email],
    );
    await blocker.query('commit');
    expect(await rejectionMessage(pending)).toContain('duplicate key');
    expect(
      await db.query.salesHistoryImports.findFirst({
        where: eq(s.salesHistoryImports.sourceSha256, batch.sourceSha256),
      }),
    ).toBeUndefined();
    expect(
      await db.query.historicalSllPurchases.findMany({
        where: eq(s.historicalSllPurchases.sourceSha256, batch.sourceSha256),
      }),
    ).toHaveLength(0);

    const results = await Promise.all([
      importSalesHistory(pool, batch, true),
      importSalesHistory(db.$client, batch, true),
    ]);
    expect(results).toContainEqual({ alreadyImported: true });
    expect(results).toContainEqual(expect.objectContaining({ applied: true, newMemberships: 1 }));
    expect(await getStudentProducts(id)).toMatchObject({ products: [] });
    expect(await getStudentProducts(existing.id)).toMatchObject({ products: ['sll'] });
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await pending?.catch(() => {});
  }
}, 15_000);

test('the prepared sales reader compares timestamp values across fractional-second formats', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'loja-pronta-sales-test-'));
  try {
    await writeFile(
      join(directory, 'manifest.json'),
      JSON.stringify({
        sourceSha256: 'a'.repeat(64),
        reportUtcOffset: '-03:00',
        preparedPurchases: 1,
      }),
    );
    const purchase: SalesHistoryInput['purchases'][number] = {
      sourceRow: 2,
      transaction: 'HPTestFraction',
      email: 'buyer@example.invalid',
      name: 'Test Buyer',
      sourceProductId: '3454404',
      product: 'sll',
      purchasedAt: '2025-06-01T18:00:00Z',
      confirmedAt: '2025-06-01T18:00:00.500Z',
      expiresAt: '2026-06-01T18:00:00.000Z',
      eligibility: 'expired',
    };
    const file = join(directory, 'purchases.json');
    await writeFile(file, JSON.stringify([purchase]));
    expect((await readSalesHistory(directory)).purchases).toEqual([purchase]);
    await writeFile(
      file,
      JSON.stringify([
        {
          ...purchase,
          purchasedAt: '2025-06-01T18:00:00.500Z',
          confirmedAt: '2025-06-01T18:00:00Z',
          expiresAt: '2026-06-01T18:00:00.500Z',
        },
      ]),
    );
    expect(await rejectionMessage(readSalesHistory(directory))).toBe(
      'Inconsistent prepared purchase.',
    );

    const content = Buffer.from(JSON.stringify([purchase]));
    const preparedSha256 = createHash('sha256').update(content).digest('hex');
    await writeFile(file, content);
    await writeFile(
      join(directory, 'manifest.json'),
      JSON.stringify({
        formatVersion: 2,
        sourceSha256: 'a'.repeat(64),
        preparedSha256,
        reportUtcOffset: '-03:00',
        preparedPurchases: 1,
      }),
    );
    expect((await readSalesHistory(directory)).preparedSha256).toBe(preparedSha256);
    await writeFile(file, JSON.stringify([{ ...purchase, name: 'Different Buyer' }]));
    expect(await rejectionMessage(readSalesHistory(directory))).toBe(
      'Prepared fingerprint mismatch.',
    );
  } finally {
    await rm(join(directory, 'manifest.json'), { force: true });
    await rm(join(directory, 'purchases.json'), { force: true });
    await rmdir(directory);
  }
});

test('historical refunds revoke only SLL; later approvals and repeated imports cannot restore it', async () => {
  const a = await account(),
    batch = input([a.email]),
    p = batch.purchases[0]!;
  const code = randomUUID();
  codes.push(code);
  await importSalesHistory(pool, batch, true);
  await db.insert(s.manualProductGrants).values({ userId: a.id, product: 'loja-pronta' });
  await db.insert(s.studentProducts).values({ userId: a.id, product: 'loja-pronta' });
  await processHotmartEvent(notification(a.email, p.transaction, code, 'PURCHASE_REFUNDED'));
  expect((await getStudentProducts(a.id)).products).toEqual(['loja-pronta']);
  await processHotmartEvent(
    notification(a.email, p.transaction, code, 'PURCHASE_COMPLETE', Date.now() - 1000),
  );
  await importSalesHistory(pool, batch, true);
  expect((await getStudentProducts(a.id)).products).toEqual(['loja-pronta']);
});

test('webhook terms use original purchase dates and cannot be extended by completion events', async () => {
  const a = await account(),
    code = randomUUID(),
    transaction = randomUUID();
  codes.push(code);
  await db.insert(s.hotmartProductMappings).values({ productUcode: code, access: 'sll' });
  const original = Date.now() - 100 * 86400000;
  await processHotmartEvent(
    notification(a.email, transaction, code, 'PURCHASE_APPROVED', original),
  );
  expect((await getStudentProducts(a.id)).products).toEqual(['sll']);
  await processHotmartEvent(
    notification(a.email, transaction, code, 'PURCHASE_COMPLETE', Date.now() - 1000),
  );
  const p = await db.query.hotmartPurchases.findFirst({
    where: eq(s.hotmartPurchases.transaction, transaction),
  });
  expect(p!.purchasedAt!.getTime()).toBe(original);
  expect(p!.expiresAt).toEqual(purchaseExpiresAt(new Date(original)));
  const missing = notification(a.email, randomUUID(), code, 'PURCHASE_APPROVED');
  expect(await processHotmartEvent(missing)).toBe('Compra sem data original; acesso não liberado.');
  missing.data.purchase.order_date = original;
  expect(await processHotmartEvent(missing)).toBe('Compra aprovada; acesso liberado.');
  await pool.query('UPDATE hotmart_purchases SET expires_at=now() WHERE user_id=$1', [a.id]);
  expect((await getStudentProducts(a.id)).products).toEqual([]);
});
