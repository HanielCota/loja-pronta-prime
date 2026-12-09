import { expect, test } from 'bun:test';
import { readStoreSetupPrice } from './store-setup-fields';

test('reads prices as integer cents with decimal comma or dot', () => {
  expect(readStoreSetupPrice('89,90')).toBe(8990);
  expect(readStoreSetupPrice('10.5')).toBe(1050);
  expect(readStoreSetupPrice(' 0,01 ')).toBe(1);
  expect(readStoreSetupPrice('0')).toBeNull();
  expect(readStoreSetupPrice('1e3')).toBeNull();
  expect(readStoreSetupPrice('1000001')).toBeNull();
  expect(readStoreSetupPrice('10,001')).toBeNull();
});
