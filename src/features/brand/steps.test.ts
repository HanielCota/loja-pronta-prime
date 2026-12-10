import { expect, test } from 'bun:test';
import { brandLogoSrc } from './steps';

test('the selected logo URL identifies the file without the account storage path', () => {
  expect(brandLogoSrc({ logoImage: 'logos/account/example.png' })).toBe(
    '/loja-pronta/marca/logo.png?v=access-example.png',
  );
});
