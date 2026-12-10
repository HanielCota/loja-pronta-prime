import { describe, expect, test } from 'bun:test';
import { signSellBridgeEvent, verifySellBridgeSignature } from './webhook-signature';

const secret = 'whsec_test_only_value';
const eventId = '8d4b0f4e-6a3f-4bde-9b52-2b0c3a1d9e10';
const rawBody = '{"id":"8d4b0f4e-6a3f-4bde-9b52-2b0c3a1d9e10","type":"store.connected"}';
const now = 1_800_000_000;

function check(overrides: Partial<Parameters<typeof verifySellBridgeSignature>[0]> = {}) {
  const timestamp = String(now);
  return verifySellBridgeSignature({
    secret,
    eventId,
    timestamp,
    signature: signSellBridgeEvent({ secret, eventId, timestamp, rawBody }),
    rawBody,
    nowInSeconds: now,
    ...overrides,
  });
}

describe('verifySellBridgeSignature', () => {
  test('accepts a correctly signed event', () => {
    expect(check()).toEqual({ ok: true });
  });

  test('refuses a changed body', () => {
    expect(check({ rawBody: rawBody.replace('connected', 'completed') })).toEqual({
      ok: false,
      reason: 'bad_signature',
    });
  });

  test('refuses a signature made with another secret', () => {
    const timestamp = String(now);
    const signature = signSellBridgeEvent({ secret: 'other', eventId, timestamp, rawBody });

    expect(check({ signature })).toEqual({ ok: false, reason: 'bad_signature' });
  });

  test('refuses a timestamp more than 300 seconds away', () => {
    expect(check({ nowInSeconds: now + 301 })).toEqual({ ok: false, reason: 'stale_timestamp' });
    expect(check({ nowInSeconds: now - 301 })).toEqual({ ok: false, reason: 'stale_timestamp' });
  });

  test('refuses missing headers and a non-numeric timestamp', () => {
    expect(check({ signature: null })).toEqual({ ok: false, reason: 'missing_headers' });
    expect(check({ timestamp: 'abc' })).toEqual({ ok: false, reason: 'stale_timestamp' });
  });

  test('refuses a signature of another length without throwing', () => {
    expect(check({ signature: 'v1=short' })).toEqual({ ok: false, reason: 'bad_signature' });
  });
});
