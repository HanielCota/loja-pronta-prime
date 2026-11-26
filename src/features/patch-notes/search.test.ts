import { describe, expect, test } from 'bun:test';
import type { PatchNoteDay } from './entries';
import { searchPatchNotes } from './search';

const days = [
  {
    date: '2026-11-26',
    changes: [
      { kind: 'Melhoria', title: 'Busca por telefone', description: 'Busca no painel.' },
      { kind: 'Correção', title: 'Edição de conta', description: 'Ajuste no formulário.' },
      { kind: 'Correção', title: 'Nome da conta', description: 'Ajuste no formulário de edição.' },
    ],
  },
  {
    date: '2026-11-25',
    changes: [
      { kind: 'Correção', title: 'Contatos', description: 'Edição de contatos pelo formulário.' },
    ],
  },
] as const satisfies readonly PatchNoteDay[];

describe('searchPatchNotes', () => {
  test('matches unaccented terms across the title, description, and category in the original order', () => {
    expect(searchPatchNotes(days, '  CORRECAO  formulario edicao  ')).toEqual([
      { date: days[0].date, changes: days[0].changes.slice(1) },
      days[1],
    ]);
  });

  test('omits days without matches', () => {
    const results = searchPatchNotes(days, 'telefone');
    expect(results).toEqual([{ date: days[0].date, changes: days[0].changes.slice(0, 1) }]);
    expect(searchPatchNotes(days, 'senha')).toEqual([]);
  });

  test('returns the full history for a blank query', () => {
    expect(searchPatchNotes(days, '   ')).toBe(days);
  });
});
