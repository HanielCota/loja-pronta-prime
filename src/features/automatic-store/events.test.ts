import { describe, expect, test } from 'bun:test';
import { parseSellBridgeEvent, refusedEventCode } from './events';

const id = '3f2b8a7e-1c4d-4e5f-8a9b-0c1d2e3f4a5b';

function envelope(type: string, data: unknown) {
  return { id, type, createdAt: '2026-12-10T07:20:00Z', subject: 'user-1', data };
}

describe('parseSellBridgeEvent', () => {
  test('reads account.confirmed when the owner signed in to SellBridge', () => {
    const body = envelope('account.confirmed', {
      organizationId: 'org-1',
      confirmedAt: '2026-12-10T12:00:00Z',
    });

    const parsed = parseSellBridgeEvent(body, id);

    expect(parsed.kind).toBe('known');
    if (parsed.kind === 'known' && parsed.event.type === 'account.confirmed') {
      expect(parsed.event.data.organizationId).toBe('org-1');
    }
  });

  test('reads store.connected and turns a numeric shop id into text', () => {
    const body = envelope('store.connected', {
      connectionId: '0b9c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4',
      storeId: 'store-1',
      shopId: 123,
      shopName: 'Loja da Maria',
      shopUrl: 'https://shopee.com.br/lojadamaria',
    });

    const parsed = parseSellBridgeEvent(body, id);

    expect(parsed.kind).toBe('known');
    if (parsed.kind === 'known' && parsed.event.type === 'store.connected') {
      expect(parsed.event.data.shopId).toBe('123');
    }
  });

  test('refuses an envelope whose id differs from the signed header', () => {
    const body = envelope('account.created', { organizationId: 'org-1' });

    expect(parseSellBridgeEvent(body, '00000000-0000-4000-8000-000000000000')).toEqual({
      kind: 'invalid',
      type: 'account.created',
      subject: 'user-1',
      fields: ['id'],
    });
  });

  test('accepts and flags an unknown type so it can be acknowledged', () => {
    expect(parseSellBridgeEvent(envelope('store.renamed', {}), id)).toEqual({
      kind: 'unknown',
      id,
      type: 'store.renamed',
    });
  });

  test('refuses a known type with broken data', () => {
    expect(parseSellBridgeEvent(envelope('setup.completed', { setupId: 'x' }), id)).toEqual({
      kind: 'invalid',
      type: 'setup.completed',
      subject: 'user-1',
      fields: ['data.setupId', 'data.published', 'data.failed', 'data.skipped'],
    });
  });

  test('reads account.linked while the organization is still unknown', () => {
    const body = envelope('account.linked', { organizationId: null, via: 'email' });

    const parsed = parseSellBridgeEvent(body, id);

    expect(parsed.kind).toBe('known');
    if (parsed.kind === 'known' && parsed.event.type === 'account.linked') {
      expect(parsed.event.data.organizationId).toBeNull();
    }
  });

  // One payload per event, shaped as SellBridge sends it (contract, section 3).
  const setupId = '0b9c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4';
  const sellBridgePayloads: ReadonlyArray<[string, unknown]> = [
    ['account.created', { organizationId: 'org-1' }],
    ['account.linked', { organizationId: null, via: 'cpf' }],
    ['account.confirmed', { organizationId: 'org-1', confirmedAt: '2026-12-11T09:25:00.000Z' }],
    ['account.needs_support', { reason: 'loja_pronta_email_in_other_area', supportTicketId: null }],
    [
      'store.connected',
      {
        connectionId: setupId,
        storeId: 'store-1',
        shopId: '123',
        shopName: 'Loja da Maria',
        shopUrl: 'https://shopee.com.br/shop/123',
      },
    ],
    ['store.connection_failed', { connectionId: setupId, reason: 'denied' }],
    [
      'setup.product_published',
      { setupId, productId: 'p-1', listingId: null, listingUrl: null, published: 1, total: 3 },
    ],
    [
      'setup.product_failed',
      { setupId, productId: 'p-2', code: 'no_stock', published: 0, failed: 0, total: 3 },
    ],
    [
      'setup.completed',
      {
        setupId,
        published: 1,
        failed: 1,
        skipped: 1,
        shopUrl: 'https://shopee.com.br/shop/123',
      },
    ],
    ['setup.failed', { setupId, code: 'nothing_published', failed: 2, skipped: 1 }],
  ];

  test.each(sellBridgePayloads)('reads %s as SellBridge sends it', (type, data) => {
    const parsed = parseSellBridgeEvent(envelope(type, data), id);

    expect(parsed.kind).toBe('known');
  });

  test('refuses a shop link that is not http or https', () => {
    const body = envelope('setup.completed', {
      setupId: '0b9c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4',
      published: 1,
      failed: 0,
      skipped: 0,
      shopUrl: 'javascript:alert(1)',
    });

    expect(parseSellBridgeEvent(body, id)).toMatchObject({
      kind: 'invalid',
      fields: ['data.shopUrl'],
    });
  });

  test('names the broken envelope fields when even the envelope is wrong', () => {
    expect(parseSellBridgeEvent({ id, type: 'store.connected' }, id)).toEqual({
      kind: 'invalid',
      type: null,
      subject: null,
      fields: ['createdAt', 'subject', 'data'],
    });
  });

  test.each(['seller_registration', 'shop_banned'])(
    'reads store.connection_failed with the Shopee reason %s',
    (reason) => {
      const body = envelope('store.connection_failed', {
        connectionId: '0b9c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4',
        reason,
      });

      const parsed = parseSellBridgeEvent(body, id);

      expect(parsed.kind).toBe('known');
      if (parsed.kind === 'known' && parsed.event.type === 'store.connection_failed') {
        expect(parsed.event.data.reason).toBe(reason);
      }
    },
  );

  test('never puts the values of the event in the code, only type and field names', () => {
    const body = envelope('store.connection_failed', {
      connectionId: '0b9c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4',
      reason: 'maria@example.com',
    });
    const parsed = parseSellBridgeEvent(body, id);

    expect(parsed.kind).toBe('invalid');
    if (parsed.kind === 'invalid') {
      expect(refusedEventCode(parsed)).toBe('invalid_event:store.connection_failed:data.reason');
    }
  });

  test('builds a safe code without a type', () => {
    expect(refusedEventCode({ type: null, fields: ['corpo'] })).toBe(
      'invalid_event:sem_tipo:corpo',
    );
    expect(refusedEventCode({ type: '<x>', fields: ['a b'] })).toBe('invalid_event:x:ab');
  });
});
