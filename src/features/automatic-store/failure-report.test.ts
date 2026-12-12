import { describe, expect, test } from 'bun:test';
import {
  ACCOUNT_GIVE_UP_ATTEMPT,
  eventFailure,
  flowFailureMessage,
  flowFailureReason,
  shouldReportAccountFailure,
} from './failure-report';

describe('flowFailureMessage', () => {
  test('names the student by e-mail and gives the reason in Portuguese with the code', () => {
    const message = flowFailureMessage({ studentEmail: 'maria@example.com', code: 'unavailable' });

    expect(message).toBe(
      'Aluna: maria@example.com · Motivo: O SellBridge não respondeu (código unavailable)',
    );
  });

  test('says the student is unknown when there is none, as in a refused event', () => {
    expect(flowFailureMessage({ studentEmail: null, code: 'signature' })).toStartWith(
      'Aluna não identificada · ',
    );
  });

  test('an unknown code becomes a plain refusal and loses anything that is not a code', () => {
    expect(flowFailureReason('http_418 <b>x</b>')).toBe(
      'O SellBridge recusou o pedido (código http_418bxb)',
    );
    expect(flowFailureReason('')).toBe('O SellBridge recusou o pedido (código sem_codigo)');
  });

  test('explains the Shopee refusals for an unfinished seller registration and a banned shop', () => {
    expect(flowFailureReason('seller_registration')).toBe(
      'A Shopee ainda não liberou a loja: falta terminar o cadastro de vendedor (código seller_registration)',
    );
    expect(flowFailureReason('shop_banned')).toBe(
      'A loja está bloqueada (banida) pela Shopee (código shop_banned)',
    );
  });

  test('a refused event keeps the known reason and shows its type and fields', () => {
    expect(flowFailureReason('invalid_event:store.connected:data.shopUrl')).toBe(
      'O aviso veio num formato inválido (código invalid_event:store.connected:data.shopUrl)',
    );
  });
});

describe('shouldReportAccountFailure', () => {
  test('a passing failure is reported only when the retries run out', () => {
    for (let attempt = 1; attempt < ACCOUNT_GIVE_UP_ATTEMPT; attempt += 1) {
      expect(
        shouldReportAccountFailure({
          attempt,
          retryable: true,
          code: 'unavailable',
          previousCode: null,
        }),
      ).toBe(false);
    }

    expect(
      shouldReportAccountFailure({
        attempt: ACCOUNT_GIVE_UP_ATTEMPT,
        retryable: true,
        code: 'unavailable',
        previousCode: 'unavailable',
      }),
    ).toBe(true);
  });

  test('a refusal is reported once, not again on each later attempt with the same code', () => {
    const first = { attempt: 1, retryable: false, code: 'invalid_cpf', previousCode: null };

    expect(shouldReportAccountFailure(first)).toBe(true);
    expect(shouldReportAccountFailure({ ...first, attempt: 2, previousCode: 'invalid_cpf' })).toBe(
      false,
    );
  });
});

describe('eventFailure', () => {
  test('turns the failure events into entries and ignores the others', () => {
    expect(eventFailure({ type: 'setup.failed', data: { code: 'shopee_down' } })).toEqual({
      failure: 'setupFailed',
      code: 'shopee_down',
    });
    expect(eventFailure({ type: 'store.connection_failed', data: { reason: 'denied' } })).toEqual({
      failure: 'shopeeConnection',
      code: 'denied',
    });
    expect(eventFailure({ type: 'account.needs_support', data: { reason: 'cpf_in_use' } })).toEqual(
      { failure: 'needsSupport', code: 'cpf_in_use' },
    );
    expect(eventFailure({ type: 'setup.completed', data: {} })).toBeNull();
  });
});
