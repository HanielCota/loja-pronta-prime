import { describe, expect, test } from 'bun:test';
import {
  describePresence,
  formatLastSeen,
  isOnline,
  normalizePresencePath,
  HEARTBEAT_MS,
  ONLINE_WINDOW_MS,
  PRESENCE_REFRESH_MS,
} from './presence';

describe('normalizePresencePath', () => {
  test('strips the query string and fragment', () => {
    expect(normalizePresencePath('/sll/metodo?aba=1#topo')).toBe('/sll/metodo');
  });

  test('rejects malformed and external paths', () => {
    expect(normalizePresencePath('https://site.com/x')).toBeNull();
    expect(normalizePresencePath('//site.com/x')).toBeNull();
    expect(normalizePresencePath('/<script>')).toBeNull();
    expect(normalizePresencePath('/sll\n')).toBeNull();
    expect(normalizePresencePath(`/${'a'.repeat(250)}`)).toBeNull();
    expect(normalizePresencePath(42)).toBeNull();
  });

  test('keeps only known route shapes and canonical lesson IDs', () => {
    expect(normalizePresencePath('/sll/cursos/private-slug/')).toBe('/sll/cursos/curso');
    expect(normalizePresencePath('/loja-pronta/previous-stores/private-id/import')).toBe(
      '/loja-pronta/previous-stores',
    );
    expect(normalizePresencePath('/perfil/private-segment')).toBe('/');
    expect(normalizePresencePath('/sll/metodo-unrecognized')).toBe('/');
    expect(normalizePresencePath('/sll/aula/3F2B7C1E-8A4D-4F6B-9C2E-1A2B3C4D5E6F/')).toBe(
      '/sll/aula/3f2b7c1e-8a4d-4f6b-9c2e-1a2b3c4d5e6f',
    );
  });
});

describe('describePresence', () => {
  test('names the independent Zé course and resolves its lesson titles', () => {
    expect(describePresence('/ze-mauro')).toEqual({ area: 'Curso Zé Mauro', page: 'Meu curso' });
    const id = '3f2b7c1e-8a4d-4f6b-9c2e-1a2b3c4d5e6f';
    expect(describePresence(`/ze-mauro/aula/${id}`)).toEqual({
      area: 'Curso Zé Mauro',
      page: 'Assistindo uma aula',
      lessonId: id,
    });
  });
  test('labels SLL, store and profile pages', () => {
    expect(describePresence('/sll')).toEqual({ area: 'SLL', page: 'Painel' });
    expect(describePresence('/sll/metodo/etapa/abc')).toEqual({
      area: 'SLL',
      page: 'Uma etapa do Método',
    });
    expect(describePresence('/sll/metodo')).toEqual({ area: 'SLL', page: 'Método' });
    expect(describePresence('/loja-pronta/marca/2')).toEqual({
      area: 'Loja Pronta',
      page: 'Estúdio do logo',
    });
    expect(describePresence('/loja-pronta/marca/pronta')).toEqual({
      area: 'Loja Pronta',
      page: 'Marca pronta',
    });
    expect(describePresence('/perfil')).toEqual({ area: 'Perfil', page: 'Ajustes da conta' });
  });

  test('keeps the lesson ID for title lookup', () => {
    const id = '3f2b7c1e-8a4d-4f6b-9c2e-1a2b3c4d5e6f';
    expect(describePresence(`/sll/aula/${id}`)).toEqual({
      area: 'SLL',
      page: 'Assistindo uma aula',
      lessonId: id,
    });
  });

  test('does not display an unrecognized stored path', () => {
    expect(describePresence('/unknown/private-value')).toEqual({
      area: null,
      page: 'Página não identificada',
    });
  });

  test('only canonical UUID shapes reach the lesson title lookup', () => {
    const malformed = `/sll/aula/${'-'.repeat(36)}`;
    expect(describePresence(malformed)).toEqual({ area: null, page: 'Página não identificada' });
    expect(describePresence('/sll/aula/3F2B7C1E-8A4D-4F6B-9C2E-1A2B3C4D5E6F').lessonId).toBe(
      '3f2b7c1e-8a4d-4f6b-9c2e-1a2b3c4d5e6f',
    );
  });
});

describe('formatLastSeen and isOnline', () => {
  const now = new Date('2026-10-07T12:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);

  test('formats relative time', () => {
    expect(formatLastSeen(ago(20_000), now)).toBe('Agora');
    expect(formatLastSeen(ago(5 * 60_000), now)).toBe('Há 5 min');
    expect(formatLastSeen(ago(3 * 3_600_000), now)).toBe('Há 3 h');
  });

  test('handles the minute, hour and day boundaries', () => {
    expect(formatLastSeen(ago(59_499), now)).toBe('Agora');
    expect(formatLastSeen(ago(60_000), now)).toBe('Há 1 min');
    expect(formatLastSeen(ago(3_599_000), now)).toBe('Há 59 min');
    expect(formatLastSeen(ago(3_600_000), now)).toBe('Há 1 h');
    expect(formatLastSeen(ago(24 * 3_600_000 - 1000), now)).toBe('Há 23 h');
    expect(formatLastSeen(new Date(now.getTime() + 60_000), now)).toBe('Agora');
  });

  test('uses São Paulo time for dates', () => {
    const late = new Date('2026-10-08T01:30:00Z');
    const text = formatLastSeen(late, new Date('2026-10-10T12:00:00Z'));
    expect(text).toContain('07/10/2026');
    expect(text).toContain('22:30');
  });

  test('requires a timestamp within the inclusive online window', () => {
    expect(isOnline(ago(-1), now)).toBe(false);
    expect(isOnline(now, now)).toBe(true);
    expect(isOnline(ago(ONLINE_WINDOW_MS), now)).toBe(true);
    expect(isOnline(ago(ONLINE_WINDOW_MS + 1), now)).toBe(false);
    expect(isOnline(new Date(NaN), now)).toBe(false);
  });

  test('invalid timestamps produce a fallback instead of throwing', () => {
    expect(formatLastSeen(new Date(NaN), now)).toBe('Horário indisponível');
    expect(formatLastSeen(now, new Date(NaN))).toBe('Horário indisponível');
  });
});

test('the online window allows one skipped refresh and two missed reports', () => {
  expect(PRESENCE_REFRESH_MS).toBeGreaterThan(HEARTBEAT_MS);
  expect(PRESENCE_REFRESH_MS).toBeLessThan(2 * HEARTBEAT_MS);
  expect(4 * HEARTBEAT_MS).toBeLessThanOrEqual(ONLINE_WINDOW_MS);
});
