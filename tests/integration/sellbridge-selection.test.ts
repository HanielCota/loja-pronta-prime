import { afterAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  readSupplierSelection,
  writeSupplierSelection,
} from '@/features/sellbridge/server/selection';
import { db } from '@/server/db';
import { user } from '@/server/db/schema';

const userId = randomUUID();

afterAll(async () => {
  await db.delete(user).where(eq(user.id, userId));
  await db.$client.end();
});

test('concurrent saves preserve the latest selection and keep each area independent', async () => {
  await db
    .insert(user)
    .values({ id: userId, name: 'Supplier selection fixture', email: `${userId}@example.invalid` });
  const initial = {
    userId,
    area: 'loja-pronta' as const,
    supplierId: randomUUID(),
    supplierPage: 2,
    products: [],
  };
  const product = { id: randomUUID(), title: 'Selected product' };

  const inserts = await Promise.all([
    writeSupplierSelection(initial, 0),
    writeSupplierSelection(initial, 0),
  ]);
  expect(inserts.toSorted()).toEqual([false, true]);
  expect(await writeSupplierSelection({ ...initial, products: [product] }, 1)).toBe(true);
  expect(await writeSupplierSelection(initial, 1)).toBe(false);
  expect(await readSupplierSelection(userId, 'loja-pronta')).toMatchObject({
    supplierPage: 2,
    products: [product],
    version: 2,
  });
  expect(await readSupplierSelection(userId, 'sll')).toBeUndefined();

  expect(await writeSupplierSelection({ ...initial, area: 'sll' }, 0)).toBe(true);
  expect(await readSupplierSelection(userId, 'sll')).toMatchObject({ products: [], version: 1 });
});
