import { describe, expect, test } from 'bun:test';
import { asRecord } from './as-record';

describe('asRecord', () => {
  test('devolve o próprio objeto', () => {
    const value = { storeName: 'Loja' };
    expect(asRecord(value)).toBe(value);
  });

  test('valores que não são objeto viram objeto vazio', () => {
    for (const value of [null, undefined, 'texto', 3, true]) {
      expect(asRecord(value)).toEqual({});
    }
  });

  test('lista continua sendo objeto, como antes', () => {
    const list = ['a'];
    expect(asRecord(list)).toBe(list as unknown as Record<string, unknown>);
  });
});
