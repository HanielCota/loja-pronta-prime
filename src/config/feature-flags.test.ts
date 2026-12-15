import { afterEach, describe, expect, test } from 'bun:test';
import { isFeatureEnabled } from './feature-flags';

const original = process.env.SHOPEE_PUBLICATION_ENABLED;

afterEach(() => {
  if (original === undefined) delete process.env.SHOPEE_PUBLICATION_ENABLED;
  else process.env.SHOPEE_PUBLICATION_ENABLED = original;
});

describe('isFeatureEnabled', () => {
  test('só o texto exato "true" liga a chave', () => {
    process.env.SHOPEE_PUBLICATION_ENABLED = 'true';
    expect(isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED')).toBe(true);

    for (const value of ['false', 'TRUE', '1', 'on', ' true', '']) {
      process.env.SHOPEE_PUBLICATION_ENABLED = value;
      expect(isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED')).toBe(false);
    }
  });

  test('sem a variável, fica desligada', () => {
    delete process.env.SHOPEE_PUBLICATION_ENABLED;
    expect(isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED')).toBe(false);
  });

  test('lê o ambiente a cada chamada', () => {
    process.env.SHOPEE_PUBLICATION_ENABLED = 'true';
    expect(isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED')).toBe(true);
    process.env.SHOPEE_PUBLICATION_ENABLED = 'false';
    expect(isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED')).toBe(false);
  });
});
