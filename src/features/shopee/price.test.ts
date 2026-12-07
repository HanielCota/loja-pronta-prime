import { expect, test } from 'bun:test';
import {
  reportedShopeePriceCents,
  shopeePriceCents,
  shopeePriceInputSchema,
  shopeePriceSchema,
} from './price';

test('requires a consistent Brazilian or unlabelled price', () => {
  const brl = { currency: 'BRL', original_price: 19.99 };
  const usd = { currency: 'USD', original_price: 19.99 };
  expect(reportedShopeePriceCents([usd, brl])).toBe(1999);
  expect(reportedShopeePriceCents([brl, brl])).toBe(1999);
  expect(reportedShopeePriceCents([{ original_price: 19.99 }])).toBe(1999);
  expect(reportedShopeePriceCents([usd])).toBeNull();
  expect(reportedShopeePriceCents([brl, { ...brl, original_price: 20 }])).toBeNull();
  expect(reportedShopeePriceCents([{ original_price: 19.99 }, { original_price: 20 }])).toBeNull();
  expect(reportedShopeePriceCents([])).toBeNull();
});

test('converts whole cents without treating floating-point multiplication noise as a fraction', () => {
  for (const cents of [1, 29, 57, 1999, 9999, 99_999_999, 100_000_000]) {
    expect(shopeePriceCents(cents / 100)).toBe(cents);
    expect(shopeePriceSchema.safeParse(cents / 100).success).toBe(true);
  }

  for (const value of [
    NaN,
    Infinity,
    0,
    -1,
    0.001,
    20.001,
    19.999,
    1_000_000.01,
    Number.MAX_VALUE,
  ]) {
    expect(shopeePriceCents(value)).toBeNull();
    expect(shopeePriceSchema.safeParse(value).success).toBe(false);
  }
});

test('parses decimal text directly into bounded cents', () => {
  expect(shopeePriceInputSchema.parse(' 0,29 ')).toBe(29);
  expect(shopeePriceInputSchema.parse('19.9')).toBe(1990);
  expect(shopeePriceInputSchema.parse('1000000,00')).toBe(100_000_000);
  for (const value of [null, 29, '1e3', '1000000,01', '19.999', '0,00']) {
    expect(shopeePriceInputSchema.safeParse(value).success).toBe(false);
  }
});
