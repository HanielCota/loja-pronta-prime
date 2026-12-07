import { afterAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import {
  importRecoveredProducts,
  importedProduct,
  importedProducts,
  recoveredProduct,
  recoveredStore,
  recoveredStores,
  reviewImportedProduct,
  saveImportedProductReview,
} from '../../src/features/legacy-stores/server/catalog-data';
import { LEGACY_CATALOG_RUN } from '../../src/config/legacy-catalog';
import { catalogReviewSchema } from '../../src/features/legacy-stores/catalog-import';
import { readRecoveredLegacyCatalog } from '../../src/features/legacy-stores/server/recovery';
import { seedRecoveredCatalog } from '../support/recovered-catalog';
import { rejection } from '../support/rejection';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const fixtureUsers: string[] = [];
let fixture: Awaited<ReturnType<typeof seedRecoveredCatalog>> | undefined;
afterAll(async () => {
  try {
    // The suite shares a database; orphaned customers would invalidate later import checks.
    await pool.query('DELETE FROM "user" WHERE id=ANY($1::text[])', [fixtureUsers]);
    if (fixture) {
      await pool.query('DELETE FROM legacy_store_products WHERE id=ANY($1::uuid[])', [fixture.ids]);
      await pool.query('DELETE FROM legacy_stores WHERE id=$1', [fixture.storeId]);
      await pool.query('DELETE FROM legacy_customers WHERE id=$1', [fixture.customerId]);
    }
  } finally {
    await pool.end();
  }
});
test('imports only audited own products, preserves edits on retries, and isolates review and media', async () => {
  const owner = randomUUID(),
    other = randomUUID();
  fixtureUsers.push(owner, other);
  for (const id of [owner, other])
    await pool.query(
      'INSERT INTO "user"(id,name,email,email_verified,must_change_password) VALUES($1,$1,$2,true,false)',
      [id, `${id}@example.invalid`],
    );
  fixture = await seedRecoveredCatalog(pool, owner);
  const linkedStore = randomUUID();
  await pool.query(
    `INSERT INTO legacy_stores (id,customer_id,record)
     SELECT $1,customer_id,record || jsonb_build_object('loja_shopee_vinculada_id',$2::text)
     FROM legacy_stores WHERE id=$3`,
    [linkedStore, fixture.storeId.toUpperCase(), fixture.storeId],
  );
  try {
    expect(await readRecoveredLegacyCatalog(pool, owner, linkedStore)).toHaveLength(2);
    expect(await readRecoveredLegacyCatalog(pool, other, linkedStore)).toEqual([]);
  } finally {
    await pool.query('DELETE FROM legacy_stores WHERE id=$1', [linkedStore]);
  }

  expect(await recoveredStores(pool, other)).toHaveLength(0);
  expect(await recoveredStore(pool, other, fixture.storeId)).toBeUndefined();
  expect(await recoveredStore(pool, owner, 'invalid-store')).toBeUndefined();
  expect(await recoveredStore(pool, owner, fixture.storeId.toUpperCase())).toMatchObject({
    id: fixture.storeId,
    available: 2,
    imported: 0,
  });
  expect(await recoveredProduct(pool, other, fixture.ids[0]!)).toBeNull();
  await rejection(
    importRecoveredProducts(pool, other, { storeId: fixture.storeId, productIds: fixture.ids }),
  );
  expect(
    await importRecoveredProducts(pool, owner, {
      storeId: fixture.storeId,
      productIds: fixture.ids,
    }),
  ).toBe(2);
  const selectedStore = await importedProducts(pool, owner, 1, fixture.storeId);
  expect(selectedStore).toHaveLength(2);
  for (const invalidPage of [NaN, Infinity, -1, 1.5]) {
    expect(await importedProducts(pool, owner, invalidPage, fixture.storeId)).toEqual(
      selectedStore,
    );
  }

  expect(await importedProducts(pool, owner, 1_000_000_000, fixture.storeId)).toHaveLength(0);
  expect(
    selectedStore.every(
      (row) => row.store_id === fixture!.storeId && row.publication_status === null,
    ),
  ).toBe(true);
  expect(await importedProducts(pool, owner, 1, randomUUID())).toHaveLength(0);
  expect(await importedProducts(pool, owner, 1, 'invalid-store')).toHaveLength(0);
  expect(await importedProducts(pool, other, 1, fixture.storeId)).toHaveLength(0);
  const draft = await importedProduct(pool, owner, fixture.ids[0]!);
  expect(draft?.product.publicationReady).toBe(false);
  expect(draft?.product.variants.length).toBe(2);
  expect(JSON.stringify(draft?.product)).not.toContain('model_id');
  expect(await importedProduct(pool, other, fixture.ids[0]!)).toBeNull();
  const edit = {
    productId: fixture.ids[0],
    revision: 1,
    title: 'Reviewed shoes',
    description: 'Reviewed copy',
    price: '59,90',
  };
  expect(await reviewImportedProduct(pool, other, edit)).toBe(false);
  await pool.query("insert into student_products (user_id,product) values ($1,'loja-pronta')", [
    owner,
  ]);
  await pool.query(
    "insert into manual_product_grants (user_id,product) values ($1,'loja-pronta')",
    [owner],
  );
  const sessionId = randomUUID();
  await pool.query(
    `insert into session (id,user_id,token,expires_at,updated_at)
    values ($1,$2,$1,now() + interval '1 hour',now())`,
    [sessionId, owner],
  );
  const parsed = catalogReviewSchema.parse(edit);
  const blocked = await pool.connect();
  try {
    await blocked.query('begin');
    await blocked.query('select pg_advisory_xact_lock(hashtext($1))', [owner]);
    await blocked.query('delete from session where id=$1', [sessionId]);
    const pendingReview = saveImportedProductReview(pool, owner, parsed, sessionId);
    const pendingImport = importRecoveredProducts(
      pool,
      owner,
      { storeId: fixture.storeId, productIds: fixture.ids },
      sessionId,
    );
    await blocked.query('commit');
    expect(await Promise.all([pendingReview, pendingImport])).toEqual([null, null]);
    expect((await importedProduct(pool, owner, fixture.ids[0]!))?.revision).toBe(1);
  } finally {
    blocked.release();
  }

  const results = await Promise.all([
    reviewImportedProduct(pool, owner, edit),
    reviewImportedProduct(pool, owner, edit),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect((await importedProduct(pool, owner, fixture.ids[0]!))?.revision).toBe(2);
  expect(await reviewImportedProduct(pool, owner, { ...edit, title: 'Stale tab' })).toBe(false);
  expect(
    await importRecoveredProducts(pool, owner, {
      storeId: fixture.storeId,
      productIds: fixture.ids,
    }),
  ).toBe(0);
  expect((await importedProduct(pool, owner, fixture.ids[0]!))?.product.title).toBe(
    'Reviewed shoes',
  );
  expect((await importedProduct(pool, owner, fixture.ids[0]!))?.product.priceCents).toBe(5990);
  await pool.query(
    "UPDATE legacy_store_products SET record=jsonb_set(record,'{titulo}','\"Changed source\"') WHERE id=$1",
    [fixture.ids[0]],
  );
  expect(await importedProduct(pool, owner, fixture.ids[0]!)).toBeNull();
  expect(await recoveredProduct(pool, owner, fixture.ids[0]!)).toBeNull();
  await rejection(
    importRecoveredProducts(pool, owner, {
      storeId: fixture.storeId,
      productIds: [fixture.ids[0]],
    }),
  );
  await pool.query(
    "UPDATE legacy_product_recoveries SET status='review' WHERE run_id=$1 AND product_id=$2",
    [LEGACY_CATALOG_RUN, fixture.ids[1]],
  );
  expect(await recoveredProduct(pool, owner, fixture.ids[1]!)).toBeNull();
  await rejection(
    importRecoveredProducts(pool, owner, {
      storeId: fixture.storeId,
      productIds: [fixture.ids[1]],
    }),
  );
  const {
    rows: [counts],
  } = await pool.query(
    'SELECT (SELECT count(*) FROM assistant_publication_items) publications,(SELECT count(*) FROM stores WHERE user_id=$1) current_stores',
    [owner],
  );
  expect(Number(counts.publications)).toBe(0);
  expect(Number(counts.current_stores)).toBe(0);
  await pool.query('DELETE FROM "user" WHERE id=$1', [owner]);
  expect(
    (await pool.query('SELECT * FROM legacy_catalog_imports WHERE user_id=$1', [owner])).rows,
  ).toHaveLength(0);
});
