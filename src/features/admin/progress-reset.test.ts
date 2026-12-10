import { describe, expect, test } from 'bun:test';
import { progressResetMessage } from './progress-reset';

describe('progressResetMessage', () => {
  test('names only the parts that had rows', () => {
    expect(progressResetMessage({ store: 4, lessons: 0 })).toBe(
      'Progresso zerado: apagamos a loja. Ao entrar, a aluna começa do início.',
    );
    expect(progressResetMessage({ store: 0, lessons: 2 })).toBe(
      'Progresso zerado: apagamos as aulas. Ao entrar, a aluna começa do início.',
    );
    expect(progressResetMessage({ store: 1, lessons: 3 })).toBe(
      'Progresso zerado: apagamos a loja e as aulas. Ao entrar, a aluna começa do início.',
    );
  });

  test('says when there was nothing to delete', () => {
    expect(progressResetMessage({ store: 0, lessons: 0 })).toBe(
      'Essa aluna ainda não tinha progresso para apagar.',
    );
  });
});
