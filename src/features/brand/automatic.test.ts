import { describe, expect, test } from 'bun:test';
import { BRAND_DESCRIPTION_MAX, BRAND_NAME_MAX } from '@/config/brand';
import { SHOPEE_STORE } from '@/config/onboarding';
import { automaticBrandDescription, automaticBrandName } from './automatic';
import { parseBrandName } from './fields';

describe('automaticBrandName', () => {
  test('uses the Shopee store name she already has', () => {
    expect(automaticBrandName({ vendas: SHOPEE_STORE, nome: 'Bazar da Lu' }, 'Ana Souza')).toBe(
      'Bazar da Lu',
    );
  });

  test('creates a name from her answers and first name', () => {
    expect(automaticBrandName({ estilo: 'Delicado' }, 'Ana Souza')).toBe('Loja da Ana');
  });

  test('keeps the name typed in the old conversation', () => {
    expect(automaticBrandName({ estilo: 'Delicado' }, 'Ana', 'Ateliê Flor')).toBe('Ateliê Flor');
  });

  test('ignores an invalid saved name', () => {
    const name = automaticBrandName({ nome: '<script>' }, 'Ana');
    expect(name).toBe('Loja da Ana');
  });

  test('always returns a name the brand accepts', () => {
    for (const studentName of ['', 'Maria Aparecida dos Santos Oliveira', 'Zé']) {
      const name = automaticBrandName({}, studentName);
      expect(parseBrandName(name).ok).toBe(true);
      expect(name.length).toBeLessThanOrEqual(BRAND_NAME_MAX);
    }
  });
});

describe('automaticBrandDescription', () => {
  test('writes the store name and feelings into the text', () => {
    const text = automaticBrandDescription({ sentimento: ['Acolhimento'] }, 'Loja da Ana');
    expect(text).toContain('Loja da Ana');
    expect(text).toContain('acolhida');
    expect(text.length).toBeLessThanOrEqual(BRAND_DESCRIPTION_MAX);
  });
});
