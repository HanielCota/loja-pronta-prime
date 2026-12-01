import { describe, expect, test } from 'bun:test';
import { communityPath, countLabel, rowParam } from './model';

describe('countLabel', () => {
  test('uses the singular only for one', () => {
    expect(countLabel(1, 'curtida', 'curtidas')).toBe('1 curtida');
    expect(countLabel(0, 'curtida', 'curtidas')).toBe('0 curtidas');
    expect(countLabel(1200, 'comentário', 'comentários')).toBe('1.200 comentários');
  });
});

describe('communityPath', () => {
  test('keeps only the community addresses', () => {
    expect(communityPath('/sll/comunidade')).toBe('/sll/comunidade');
    expect(communityPath('/comunidades')).toBe('/comunidades');
    expect(communityPath('https://exemplo.com')).toBe('/comunidades');
    expect(communityPath(undefined)).toBe('/comunidades');
  });
});

describe('rowParam', () => {
  test('accepts positive database ids only', () => {
    expect(rowParam('42')).toBe(42);
    expect(rowParam('2147483647')).toBe(2_147_483_647);
    expect(rowParam('2147483648')).toBeUndefined();
    expect(rowParam('0')).toBeUndefined();
    expect(rowParam('-1')).toBeUndefined();
    expect(rowParam('1e3')).toBeUndefined();
    expect(rowParam(['1', '2'])).toBeUndefined();
    expect(rowParam(undefined)).toBeUndefined();
  });
});
