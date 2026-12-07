import { purchaseExpiresAt } from './access-term';

const BRASILIA_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ManualAccessTerm = { ok: true; expiresAt: Date } | { ok: false; message: string };

/** Date-only administrative terms end at the end of the chosen day in Brasília. */
function localDayEnd(value: FormDataEntryValue | null): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T23:59:59.999-03:00`);
  if (!Number.isFinite(date.getTime())) {
    return null;
  }

  const local = new Date(date.getTime() - BRASILIA_OFFSET_MS).toISOString().slice(0, 10);
  return local === value ? date : null;
}

/** Never infer a purchase date from account creation, import or first login. */
export function parseManualAccessTerm(
  data: FormData,
  suffix = '',
  now = new Date(),
  options: { allowExpired?: boolean } = {},
): ManualAccessTerm {
  const mode = data.get(`termMode${suffix}`);
  const date = localDayEnd(data.get(`termDate${suffix}`));
  const checkedAt = now.getTime();
  if (!date || !Number.isFinite(checkedAt) || (mode !== 'purchase' && mode !== 'until')) {
    return { ok: false, message: 'Escolha o tipo de prazo e informe uma data válida.' };
  }

  if (mode === 'purchase' && date.getTime() - (DAY_MS - 1) > checkedAt) {
    return { ok: false, message: 'A data da compra não pode estar no futuro.' };
  }

  const expiresAt = mode === 'purchase' ? purchaseExpiresAt(date) : date;
  if (expiresAt.getTime() <= checkedAt && !options.allowExpired) {
    return {
      ok: false,
      message: 'Esse prazo já terminou. Confira a compra antes de liberar o acesso.',
    };
  }

  return { ok: true, expiresAt };
}
