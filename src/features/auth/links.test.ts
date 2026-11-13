import { expect, test } from 'bun:test';
import { emailVerificationResultHref } from './links';

test('email confirmation returns to sign-in and preserves the encoded destination', () => {
  const next = '/sll?aula=1#material';
  const href = emailVerificationResultHref(true, next);
  const url = new URL(href, 'https://example.invalid');
  expect(url.pathname).toBe('/entrar');
  expect(url.searchParams.get('motivo')).toBe('email-confirmado');
  expect(url.searchParams.get('next')).toBe(next);
});

test('an invalid link returns to sign-in with the existing error code', () => {
  expect(emailVerificationResultHref(false)).toBe('/entrar?error=INVALID_TOKEN');
});
