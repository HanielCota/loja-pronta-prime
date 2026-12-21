import { describe, expect, test } from 'bun:test';
import {
  MAX_ERROR_WRITES_PER_MINUTE,
  consumeErrorWrite,
  type ErrorWriteBudget,
} from './write-budget';

function fill(budget: ErrorWriteBudget, source: 'server' | 'browser', now: number, times: number) {
  let last = true;
  for (let index = 0; index < times; index += 1) last = consumeErrorWrite(budget, source, now);
  return last;
}

describe('teto de gravação de erros', () => {
  test('o navegador tem teto menor que o servidor', () => {
    expect(MAX_ERROR_WRITES_PER_MINUTE.browser).toBeLessThan(MAX_ERROR_WRITES_PER_MINUTE.server);
  });

  test('aceita até o teto e recusa a próxima no mesmo minuto', () => {
    const budget: ErrorWriteBudget = {};
    expect(fill(budget, 'browser', 0, MAX_ERROR_WRITES_PER_MINUTE.browser)).toBe(true);
    expect(consumeErrorWrite(budget, 'browser', 59_999)).toBe(false);
  });

  test('relatos do navegador esgotados não tiram a vez do servidor', () => {
    const budget: ErrorWriteBudget = {};
    fill(budget, 'browser', 0, MAX_ERROR_WRITES_PER_MINUTE.browser * 10);
    expect(fill(budget, 'server', 0, MAX_ERROR_WRITES_PER_MINUTE.server)).toBe(true);
    expect(consumeErrorWrite(budget, 'server', 0)).toBe(false);
  });

  test('a janela recomeça depois de um minuto exato', () => {
    const budget: ErrorWriteBudget = {};
    fill(budget, 'server', 0, MAX_ERROR_WRITES_PER_MINUTE.server + 5);
    expect(consumeErrorWrite(budget, 'server', 60_000)).toBe(true);
  });
});
