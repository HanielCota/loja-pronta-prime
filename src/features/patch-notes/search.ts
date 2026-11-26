import type { PatchNoteDay } from './entries';

const normalize = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase('pt-BR');

export function searchPatchNotes(
  days: readonly PatchNoteDay[],
  query: string,
): readonly PatchNoteDay[] {
  const search = normalize(query);

  if (!search) {
    return days;
  }

  const terms = search.split(/\s+/u);
  return days
    .map(({ date, changes }) => ({
      date,
      changes: changes.filter(({ title, description, kind }) => {
        const text = normalize(`${title} ${description} ${kind}`);
        return terms.every((term) => text.includes(term));
      }),
    }))
    .filter((day) => day.changes.length > 0);
}
