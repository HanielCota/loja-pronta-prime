import { describe, expect, test } from 'bun:test';
import { communityPath, countLabel, postedAgo, rowParam } from './model';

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

describe('postedAgo', () => {
  const now = new Date('2026-12-02T15:00:00-03:00');
  const ago = (ms: number) => postedAgo(new Date(now.getTime() - ms), now);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  test('reads like a social feed for the last week', () => {
    expect(ago(10_000)).toBe('agora');
    expect(ago(-5 * minute)).toBe('agora');
    expect(ago(5 * minute)).toBe('há 5 minutos');
    expect(ago(hour)).toBe('há 1 hora');
    expect(ago(23 * hour)).toBe('há 23 horas');
    expect(ago(day)).toBe('ontem');
    expect(ago(3 * day)).toBe('há 3 dias');
  });

  test('shows the date after a week, with the year only when it differs', () => {
    expect(postedAgo(new Date('2026-11-12T10:00:00-03:00'), now)).toBe('12 de nov.');
    expect(postedAgo(new Date('2025-11-12T10:00:00-03:00'), now)).toBe('12 de nov. de 2025');
  });
});
