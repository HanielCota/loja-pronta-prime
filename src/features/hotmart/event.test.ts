import { describe, expect, test } from 'bun:test';
import {
  backfillsPurchaseDate,
  cleanBuyerName,
  parseHotmartEvent,
  purchaseEffect,
  shouldApplyEvent,
  transactionMismatch,
} from './event';

describe('avisos da Hotmart', () => {
  const validEvent = {
    id: 'evento-1',
    event: 'PURCHASE_APPROVED',
    creation_date: new Date('2026-10-06T12:00:00Z').getTime(),
    version: '2.0.0',
    data: {
      product: { ucode: 'curso-1' },
      buyer: { email: 'ana@exemplo.com', name: 'Ana' },
      purchase: { transaction: 'HP123' },
    },
  };

  test('preserves numeric product IDs and rejects unsafe or nonnumeric IDs', () => {
    const parsed = parseHotmartEvent({
      ...validEvent,
      data: { ...validEvent.data, product: { ucode: 'course', id: 8781486 } },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.data.product.id).toBe(8781486);
    for (const id of ['8781486', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
      expect(
        parseHotmartEvent({
          ...validEvent,
          data: { ...validEvent.data, product: { ucode: 'course', id } },
        }).success,
      ).toBe(false);
  });

  test('a transaction cannot switch numeric products even when its ucode is unchanged', () => {
    const purchase = {
      buyerEmail: 'buyer@example.invalid',
      productUcode: 'course',
      productId: 8781486,
    };
    expect(transactionMismatch(purchase, { ...purchase, productId: 8781449 })).toBe('product');
    expect(transactionMismatch(purchase, { ...purchase, productId: undefined })).toBeNull();
  });

  test('accepts documented numeric-string purchase dates without using event arrival time', () => {
    const timestamp = 1791475200000;
    for (const order_date of [timestamp, String(timestamp)]) {
      const parsed = parseHotmartEvent({
        ...validEvent,
        data: { ...validEvent.data, purchase: { transaction: 'HP123', order_date } },
      });
      expect(parsed.success).toBe(true);
      if (parsed.success) expect(parsed.data.data.purchase.order_date).toBe(timestamp);
    }
    for (const order_date of ['', 'tomorrow', true, -1, Infinity])
      expect(
        parseHotmartEvent({
          ...validEvent,
          data: { ...validEvent.data, purchase: { transaction: 'HP123', order_date } },
        }).success,
      ).toBe(false);
  });

  test('aceita aviso válido e ignora campos extras do provedor', () => {
    const parsed = parseHotmartEvent({ ...validEvent, extra: 'não guardar' });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toEqual(validEvent);
  });

  test('recusa datas não representáveis e campos excessivos antes de chegar ao banco', () => {
    for (const creation_date of [Infinity, NaN, 1.5, 0, 253_402_300_800_000])
      expect(parseHotmartEvent({ ...validEvent, creation_date }).success).toBe(false);
    expect(parseHotmartEvent({ ...validEvent, id: 'x'.repeat(201) }).success).toBe(false);
    expect(parseHotmartEvent({ ...validEvent, id: 'evento\0' }).success).toBe(false);
    expect(
      parseHotmartEvent({
        ...validEvent,
        data: { ...validEvent.data, buyer: { email: 'ana@exemplo.com', name: 'x'.repeat(2001) } },
      }).success,
    ).toBe(false);
  });

  test('nome com quebra de linha ou comprido demais é limpo, sem recusar a compra', () => {
    const parsed = parseHotmartEvent({
      ...validEvent,
      data: {
        ...validEvent.data,
        buyer: { email: 'ana@exemplo.com', name: '  Ana\n\tSilva\u0000 ' + 'x'.repeat(300) },
      },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const name = parsed.data.data.buyer.name ?? '';
      expect(name.startsWith('Ana Silva x')).toBe(true);
      expect(name.length).toBeLessThanOrEqual(200);
    }
    expect(cleanBuyerName('\u0007')).toBe('');
  });
  test('somente pagamento confirmado libera e reembolso retira', () => {
    expect(purchaseEffect('PURCHASE_APPROVED')).toBe('grant');
    expect(purchaseEffect('PURCHASE_REFUNDED')).toBe('revoke');
    expect(purchaseEffect('PURCHASE_CHARGEBACK')).toBe('revoke');
    expect(purchaseEffect('PURCHASE_BILLET_PRINTED')).toBe('ignore');
    expect(purchaseEffect('PURCHASE_CANCELED')).toBe('ignore');
  });

  test('rejeita evento incompleto', () => {
    expect(parseHotmartEvent({ event: 'PURCHASE_APPROVED' }).success).toBe(false);
  });

  test('optional fields sent as null are treated as absent instead of rejecting the event', () => {
    const parsed = parseHotmartEvent({
      ...validEvent,
      event: 'PURCHASE_REFUNDED',
      data: {
        product: { ucode: 'curso-1', id: null },
        buyer: { email: 'ana@exemplo.com', name: null },
        purchase: { transaction: 'HP123', order_date: null },
      },
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.data.product.id).toBeUndefined();
    expect(parsed.data.data.buyer.name).toBeUndefined();
    expect(parsed.data.data.purchase.order_date).toBeUndefined();
  });

  test('required fields stay required when null, empty or blank', () => {
    for (const email of [null, undefined, '', '   ', 'null'])
      expect(
        parseHotmartEvent({ ...validEvent, data: { ...validEvent.data, buyer: { email } } })
          .success,
      ).toBe(false);
    for (const transaction of [null, '', undefined])
      expect(
        parseHotmartEvent({
          ...validEvent,
          data: { ...validEvent.data, purchase: { transaction } },
        }).success,
      ).toBe(false);
    expect(
      parseHotmartEvent({ ...validEvent, data: { ...validEvent.data, product: { ucode: null } } })
        .success,
    ).toBe(false);
  });

  test('buyer email with pasted surrounding spaces is trimmed, not rejected', () => {
    const parsed = parseHotmartEvent({
      ...validEvent,
      data: { ...validEvent.data, buyer: { email: '  ana@exemplo.com \n', name: 'Ana' } },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.data.buyer.email).toBe('ana@exemplo.com');
  });

  test('não restaura uma compra com aviso anterior ao reembolso', () => {
    const refunded = { lastEventAt: new Date('2026-10-05T12:00:00Z'), active: false };
    expect(
      shouldApplyEvent(refunded, { createdAt: new Date('2026-10-05T11:00:00Z'), active: true }),
    ).toBe(false);
    expect(shouldApplyEvent(refunded, { createdAt: refunded.lastEventAt, active: true })).toBe(
      false,
    );
    expect(
      shouldApplyEvent(refunded, { createdAt: new Date('2026-10-06T12:00:00Z'), active: true }),
    ).toBe(false);
  });

  test('accepts a delayed terminal event and rejects an invalid event timestamp', () => {
    const active = { lastEventAt: new Date('2026-10-06T12:00:00Z'), active: true };
    const earlier = new Date('2026-10-05T12:00:00Z');
    expect(shouldApplyEvent(active, { createdAt: earlier, active: false })).toBe(true);
    expect(shouldApplyEvent(active, { createdAt: earlier, active: true })).toBe(false);
    expect(shouldApplyEvent(undefined, { createdAt: new Date(NaN), active: false })).toBe(false);
  });

  test('aponta quando a mesma transação chega com outro email ou produto', () => {
    const purchase = { buyerEmail: 'ana@exemplo.com', productUcode: 'curso' };
    expect(transactionMismatch(undefined, purchase)).toBeNull();
    expect(transactionMismatch(purchase, { ...purchase })).toBeNull();
    expect(transactionMismatch(purchase, { ...purchase, buyerEmail: 'ana@novo.com' })).toBe(
      'email',
    );
    expect(transactionMismatch(purchase, { ...purchase, productUcode: 'outro' })).toBe('product');
    expect(
      transactionMismatch(purchase, { buyerEmail: 'ana@novo.com', productUcode: 'outro' }),
    ).toBe('product');
  });

  test('aviso aprovado mais antigo completa só a data que faltava', () => {
    const orderDate = new Date('2026-10-01T12:00:00Z');
    const undated = { active: true, purchasedAt: null };
    expect(backfillsPurchaseDate(undated, { active: true, orderDate })).toBe(true);
    // Sem data no aviso, nada a completar.
    expect(backfillsPurchaseDate(undated, { active: true, orderDate: null })).toBe(false);
    expect(backfillsPurchaseDate(undated, { active: true, orderDate: new Date(NaN) })).toBe(false);
    // Data já gravada não é trocada por aviso antigo.
    expect(
      backfillsPurchaseDate({ active: true, purchasedAt: orderDate }, { active: true, orderDate }),
    ).toBe(false);
    // Reembolso continua terminal: nem a compra desativada nem um aviso de reembolso completam.
    expect(
      backfillsPurchaseDate({ active: false, purchasedAt: null }, { active: true, orderDate }),
    ).toBe(false);
    expect(backfillsPurchaseDate(undated, { active: false, orderDate })).toBe(false);
    expect(backfillsPurchaseDate(undefined, { active: true, orderDate })).toBe(false);
  });
});
