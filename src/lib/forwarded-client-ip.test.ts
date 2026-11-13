import { expect, test } from 'bun:test';
import { forwardedClientIp } from './forwarded-client-ip';

test('uses the configured position and canonicalizes equivalent IPv6 addresses', () => {
  expect(forwardedClientIp('192.0.2.4, 198.51.100.7, 10.0.0.1', 2)).toBe('198.51.100.7');
  expect(forwardedClientIp('2001:0DB8:0:0:0:0:0:1', 1)).toBe('2001:db8::1');
  expect(forwardedClientIp('2001:db8::1', 1)).toBe('2001:db8::1');
});

test('rejects absent or invalid addresses without changing the position of other entries', () => {
  expect(forwardedClientIp(null, 1)).toBeUndefined();
  expect(forwardedClientIp('198.51.100.7', 0)).toBeUndefined();
  expect(forwardedClientIp('198.51.100.7', 2)).toBeUndefined();
  expect(forwardedClientIp('198.51.100.7, , 10.0.0.1', 2)).toBeUndefined();
  expect(forwardedClientIp('198.51.100.7, unknown', 1)).toBeUndefined();
  expect(forwardedClientIp('fe80::1%eth0', 1)).toBeUndefined();
});
