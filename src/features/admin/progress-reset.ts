/** Partes do progresso que o admin pode zerar, na ordem em que aparecem pra quem lê o aviso. */
export const PROGRESS_RESET_PARTS = ['store', 'lessons'] as const;
export type ProgressResetPart = (typeof PROGRESS_RESET_PARTS)[number];
export type ProgressResetCounts = Record<ProgressResetPart, number>;

/** O aviso depois de zerar: diz o que saiu, ou que não havia nada pra apagar. */
export function progressResetMessage(counts: ProgressResetCounts): string {
  const removed = [
    counts.store > 0 ? 'a loja' : null,
    counts.lessons > 0 ? 'as aulas' : null,
  ].filter(Boolean);
  if (removed.length === 0) return 'Essa aluna ainda não tinha progresso para apagar.';
  return `Progresso zerado: apagamos ${removed.join(' e ')}. Ao entrar, a aluna começa do início.`;
}
