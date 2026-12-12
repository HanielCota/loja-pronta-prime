import { expect, test } from 'bun:test';
import {
  catalogReviewSchema,
  recoveredImageKey,
  recoveredSelectionSchema,
  validateReview,
} from './catalog-import';

const id = '00000000-0000-4000-8000-000000000001';
test('rejects empty or oversized imports and deduplicates selection identifiers', () => {
  expect(recoveredSelectionSchema.safeParse({ storeId: id, productIds: [] }).success).toBe(false);
  expect(
    recoveredSelectionSchema.safeParse({ storeId: id, productIds: Array(51).fill(id) }).success,
  ).toBe(false);
  expect(recoveredSelectionSchema.parse({ storeId: id, productIds: [id, id] }).productIds).toEqual([
    id,
  ]);
  expect(recoveredSelectionSchema.safeParse({ storeId: 'other', productIds: [id] }).success).toBe(
    false,
  );
});
test('accepts decimal currency without trusting separators, exponents or negative values', () => {
  const input = {
    productId: id,
    revision: '1',
    title: 'Shoes',
    description: 'Product details',
    price: '49,90',
  };
  expect(catalogReviewSchema.parse(input).price).toBe(4990);
  expect(catalogReviewSchema.parse({ ...input, price: '1000000,00' }).price).toBe(100_000_000);
  for (const price of ['0', '-1', '1e5', '1.200,90', 'Infinity', '12,345', '1000000,01']) {
    expect(catalogReviewSchema.safeParse({ ...input, price }).success).toBe(false);
  }

  expect(catalogReviewSchema.safeParse({ ...input, title: ' ' }).success).toBe(false);
  expect(catalogReviewSchema.parse({ ...input, revision: '2147483647' }).revision).toBe(2147483647);
  for (const revision of [null, true, [1], '01', '1e0', '0x1', '2147483648', 1.5, NaN]) {
    expect(catalogReviewSchema.safeParse({ ...input, revision }).success).toBe(false);
  }
});
test('failed review returns the submitted fields and the original revision', () => {
  const form = new FormData();
  const draft = {
    title: 'Novo nome',
    description: 'Descrição editada',
    revision: '2',
    price: '50,123',
  };
  for (const [name, value] of Object.entries({ ...draft, productId: id })) form.set(name, value);
  for (const price of ['0', '50,123']) {
    form.set('price', price);
    expect(validateReview(form)).toMatchObject({
      ok: false,
      draft: { ...draft, price },
      errors: { price: expect.stringContaining('maior que zero') },
    });
  }
  form.set('price', '59,90');
  expect(validateReview(form)).toMatchObject({ ok: true, data: { price: 5990, revision: 2 } });
});

test('private media keys must match the complete verified content digest', () => {
  const sha256 = 'a'.repeat(64),
    key = `recovery/shopee/images/sha256/${sha256}`;
  expect(recoveredImageKey({ sha256, key })).toBe(key);
  expect(recoveredImageKey({ sha256, key: 'logos/another-account/private.png' })).toBeNull();
  expect(recoveredImageKey({ sha256: '../secret', key })).toBeNull();
});
