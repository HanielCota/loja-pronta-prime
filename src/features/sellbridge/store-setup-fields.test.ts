import { expect, test } from 'bun:test';
import { readStoreSetupPrice, storeSetupText } from './store-setup-fields';

test('reads prices as integer cents with decimal comma or dot', () => {
  expect(readStoreSetupPrice('89,90')).toBe(8990);
  expect(readStoreSetupPrice('10.5')).toBe(1050);
  expect(readStoreSetupPrice(' 0,01 ')).toBe(1);
  expect(readStoreSetupPrice('0')).toBeNull();
  expect(readStoreSetupPrice('1e3')).toBeNull();
  expect(readStoreSetupPrice('1000001')).toBeNull();
  expect(readStoreSetupPrice('10,001')).toBeNull();
});

test('refuses emojis in the description, as SellBridge does', () => {
  const title = 'Copo térmico inox';
  expect(
    storeSetupText.safeParse({ title, description: 'Mantém a bebida gelada 🔥' }).success,
  ).toBe(false);
  expect(storeSetupText.safeParse({ title, description: 'Mantém a bebida gelada' }).success).toBe(
    true,
  );
});
