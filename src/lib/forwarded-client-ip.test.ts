import { expect, test } from 'bun:test';
import { forwardedClientAddress, forwardedRateLimitIdentity } from './forwarded-client-ip';

test('uses the configured position and groups IPv6 addresses by the first 64 bits', () => {
  expect(forwardedRateLimitIdentity('192.0.2.4, 198.51.100.7, 10.0.0.1', 2)).toBe('198.51.100.7');
  expect(forwardedRateLimitIdentity('2001:0DB8:0:0:0:0:0:1', 1)).toBe('2001:db8:0:0::/64');
  expect(forwardedRateLimitIdentity('2001:db8::ffff:0:ffff', 1)).toBe('2001:db8:0:0::/64');
  expect(forwardedRateLimitIdentity('2001:db8:0:1::1', 1)).toBe('2001:db8:0:1::/64');
  expect(forwardedRateLimitIdentity('2001::1:2:3:4:5', 1)).toBe('2001:0:0:1::/64');
  expect(forwardedRateLimitIdentity('2001:db8:1:2:3:4:5:6', 1)).toBe('2001:db8:1:2::/64');
});

test('uses the same identity for IPv4 and its mapped IPv6 representation', () => {
  expect(forwardedRateLimitIdentity('::ffff:198.51.100.7', 1)).toBe('198.51.100.7');
  expect(forwardedRateLimitIdentity('0:0:0:0:0:FFFF:c633:6407', 1)).toBe('198.51.100.7');
  expect(forwardedRateLimitIdentity('::ffff:0:1', 1)).toBe('0.0.0.1');
});

test('rejects absent or invalid addresses without changing the position of other entries', () => {
  expect(forwardedRateLimitIdentity(null, 1)).toBeUndefined();
  expect(forwardedRateLimitIdentity('198.51.100.7', 0)).toBeUndefined();
  expect(forwardedRateLimitIdentity('198.51.100.7', 2)).toBeUndefined();
  expect(forwardedRateLimitIdentity('198.51.100.7, , 10.0.0.1', 2)).toBeUndefined();
  expect(forwardedRateLimitIdentity('198.51.100.7, unknown', 1)).toBeUndefined();
  expect(forwardedRateLimitIdentity('fe80::1%eth0', 1)).toBeUndefined();
});

test('endereço do aceite vem do proxy confiável, não do primeiro da lista', () => {
  const chain = '6.6.6.6, 10.0.0.5';

  const address = forwardedClientAddress(chain, 1);

  expect(address).toBe('10.0.0.5');
});

test('endereço do aceite guarda o IPv6 completo', () => {
  expect(forwardedClientAddress('2001:db8:1:2:3:4:5:6', 1)).toBe('2001:db8:1:2:3:4:5:6');
});

test('sem proxy confiável não há endereço do aceite', () => {
  expect(forwardedClientAddress('6.6.6.6', 0)).toBeUndefined();
});
