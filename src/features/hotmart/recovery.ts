import { parseHotmartEvent, purchaseEffect } from './event';

export const HOTMART_RETRYABLE_RESULTS = [
  'Produto sem acesso configurado.',
  'Compra sem data original; acesso não liberado.',
  'ID e código do produto incompatíveis; acesso não alterado.',
  'Compra com reembolso pendente; acesso não liberado.',
] as const;

export const pendingRefundResult = HOTMART_RETRYABLE_RESULTS[3];
export const staleHotmartEventResult = 'Aviso antigo; acesso mantido.';
export const HOTMART_REVOCATION_EVENTS = ['PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK'] as const;

/**
 * Aviso que a compra mudou de e-mail na Hotmart: vai no fim do resultado guardado. As regras de
 * recuperação comparam o resultado sem ele; senão, a compra sem data de quem trocou o e-mail
 * deixava de ser reaberta e a Hotmart parava de reenviar.
 */
export const hotmartEmailChangedNote = ' O email mudou na Hotmart; a compra segue na mesma conta.';

export function withHotmartEmailChangedNote(result: string): string {
  return result + hotmartEmailChangedNote;
}

/** O resultado sem o aviso de e-mail trocado, pra comparar com as listas acima. */
export function hotmartResultBase(result: string): string {
  return result.endsWith(hotmartEmailChangedNote)
    ? result.slice(0, -hotmartEmailChangedNote.length)
    : result;
}

/** Todas as formas guardadas (com e sem o aviso de e-mail), para os filtros no banco. */
export const HOTMART_RETRYABLE_STORED_RESULTS: readonly string[] =
  HOTMART_RETRYABLE_RESULTS.flatMap((result) => [result, withHotmartEmailChangedNote(result)]);
export const STALE_HOTMART_STORED_RESULTS: readonly string[] = [
  staleHotmartEventResult,
  withHotmartEmailChangedNote(staleHotmartEventResult),
];

export function isRetryableHotmartResult(result: string) {
  const base = hotmartResultBase(result);
  return HOTMART_RETRYABLE_RESULTS.some((item) => item === base);
}

export function canRetryStoredHotmartEvent(result: string, event: string): boolean {
  return (
    isRetryableHotmartResult(result) ||
    (hotmartResultBase(result) === staleHotmartEventResult && purchaseEffect(event) === 'revoke')
  );
}

type ReplayRecord = {
  id: string;
  event: string;
  transaction: string;
  buyerEmail: string;
  productUcode: string;
  productId: number | null;
  productName: string | null;
  buyerName: string | null;
  eventVersion: string | null;
  eventCreatedAt: Date | null;
  orderedAt: Date | null;
};

/** Replays use original provider dates; older records require a real Hotmart redelivery. */
export function hotmartEventForReplay(record: ReplayRecord) {
  if (!record.eventCreatedAt || !record.eventVersion) return null;
  if (purchaseEffect(record.event) === 'grant' && !record.orderedAt) return null;
  const parsed = parseHotmartEvent({
    id: record.id,
    event: record.event,
    version: record.eventVersion,
    creation_date: record.eventCreatedAt.getTime(),
    data: {
      product: {
        ucode: record.productUcode,
        id: record.productId,
        name: record.productName,
      },
      buyer: { email: record.buyerEmail, name: record.buyerName },
      purchase: { transaction: record.transaction, order_date: record.orderedAt?.getTime() },
    },
  });
  return parsed.success ? parsed.data : null;
}
