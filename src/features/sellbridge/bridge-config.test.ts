import { expect, test } from 'bun:test';
import { parseSellBridgeBridgeConfig } from './bridge-config';

const secret = 'x'.repeat(32);

test('the bridge stays off without a secret', () => {
  expect(parseSellBridgeBridgeConfig(undefined, undefined)).toEqual({
    ok: false,
    reason: 'disabled',
  });
  expect(parseSellBridgeBridgeConfig('', 'https://app.sellbridge.com.br')).toEqual({
    ok: false,
    reason: 'disabled',
  });
});

test('a short secret is reported instead of silently disabling the bridge', () => {
  expect(parseSellBridgeBridgeConfig('x'.repeat(31), undefined)).toEqual({
    ok: false,
    reason: 'short_secret',
  });
});

test('the default origin and a trailing slash are accepted', () => {
  expect(parseSellBridgeBridgeConfig(secret, undefined)).toEqual({
    ok: true,
    secret,
    origin: 'https://app.sellbridge.com.br',
  });
  expect(parseSellBridgeBridgeConfig(secret, ' https://app.sellbridge.com.br/ ')).toEqual({
    ok: true,
    secret,
    origin: 'https://app.sellbridge.com.br',
  });
  expect(parseSellBridgeBridgeConfig(secret, 'http://localhost:4000')).toMatchObject({
    ok: true,
    origin: 'http://localhost:4000',
  });
});

test('origins with plain http, paths, queries or credentials are rejected', () => {
  for (const address of [
    'http://app.sellbridge.com.br',
    'https://app.sellbridge.com.br/api',
    'https://app.sellbridge.com.br/?x=1',
    'https://user:pass@app.sellbridge.com.br',
    'not a url',
  ]) {
    expect(parseSellBridgeBridgeConfig(secret, address)).toEqual({
      ok: false,
      reason: 'invalid_origin',
    });
  }
});
