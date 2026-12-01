import { describe, expect, test } from 'bun:test';
import { communityPath, countLabel } from './model';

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
