const CPF_LENGTH = 11;

function checkDigit(digits: readonly number[], weightStart: number): number {
  let sum = 0;
  for (const [index, digit] of digits.entries()) sum += digit * (weightStart - index);
  const rest = (sum * 10) % 11;
  return rest === 10 ? 0 : rest;
}

/**
 * O CPF que a Hotmart trouxe, só com os 11 dígitos e com os dígitos verificadores certos. CNPJ,
 * texto quebrado ou CPF com todos os dígitos iguais viram null: nesse caso o SellBridge liga só
 * pelo e-mail.
 */
export function purchaseCpf(document: string | undefined): string | null {
  if (document === undefined) return null;
  const digits = document.replace(/[.\-\s]/g, '');
  if (/^\d{11}$/.test(digits) === false || /^(\d)\1{10}$/.test(digits)) return null;
  const numbers = [...digits].map(Number);
  const first = checkDigit(numbers.slice(0, 9), 10);
  const second = checkDigit(numbers.slice(0, 10), 11);
  if (numbers[9] !== first || numbers[10] !== second || numbers.length !== CPF_LENGTH) return null;
  return digits;
}

/** Lê só o documento do comprador e a transação do aviso cru, sem guardar o resto. */
export function rawPurchaseCpf(payload: unknown): { transaction: string; cpf: string } | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const data = (payload as { data?: unknown }).data;
  if (typeof data !== 'object' || data === null) return null;
  const { buyer, purchase } = data as {
    buyer?: { document?: unknown };
    purchase?: { transaction?: unknown };
  };
  const document = buyer?.document;
  const transaction = purchase?.transaction;
  if (typeof document !== 'string' || typeof transaction !== 'string') return null;
  const cpf = purchaseCpf(document);
  return cpf === null ? null : { transaction, cpf };
}
