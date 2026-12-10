import { describe, expect, test } from 'bun:test';
import { purchaseCpf, rawPurchaseCpf } from './purchase-cpf';

describe('purchaseCpf', () => {
  test('keeps a valid CPF as 11 digits, with or without punctuation', () => {
    expect(purchaseCpf('12345678909')).toBe('12345678909');
    expect(purchaseCpf('123.456.789-09')).toBe('12345678909');
  });

  test('drops a CPF with a wrong check digit', () => {
    expect(purchaseCpf('12345678900')).toBeNull();
  });

  test('drops repeated digits, a CNPJ, empty and missing values', () => {
    expect(purchaseCpf('11111111111')).toBeNull();
    expect(purchaseCpf('11.222.333/0001-81')).toBeNull();
    expect(purchaseCpf('')).toBeNull();
    expect(purchaseCpf(undefined)).toBeNull();
  });
});

describe('rawPurchaseCpf', () => {
  test('reads the buyer CPF and the transaction from the raw notice', () => {
    const payload = {
      data: { buyer: { document: '123.456.789-09' }, purchase: { transaction: 'HP1' } },
    };

    expect(rawPurchaseCpf(payload)).toEqual({ transaction: 'HP1', cpf: '12345678909' });
  });

  test('returns null when the notice has no usable CPF', () => {
    expect(rawPurchaseCpf({ data: { buyer: {}, purchase: { transaction: 'HP1' } } })).toBeNull();
    expect(rawPurchaseCpf(null)).toBeNull();
    expect(
      rawPurchaseCpf({
        data: { buyer: { document: '12345678900' }, purchase: { transaction: 'HP1' } },
      }),
    ).toBeNull();
  });
});
