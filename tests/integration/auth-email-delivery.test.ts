import { afterEach, expect, mock, test } from 'bun:test';
import { env } from '@/config/env';
import { sendPasswordResetEmail } from '@/server/auth/emails';
import { rejection } from '../support/rejection';

const originalFetch = globalThis.fetch;
const originalApiKey = env.RESEND_API_KEY;
const originalSender = env.EMAIL_FROM;
const originalDelivery = process.env.EMAIL_DELIVERY;

afterEach(() => {
  globalThis.fetch = originalFetch;
  env.RESEND_API_KEY = originalApiKey;
  env.EMAIL_FROM = originalSender;
  if (originalDelivery === undefined) {
    delete process.env.EMAIL_DELIVERY;
  } else {
    process.env.EMAIL_DELIVERY = originalDelivery;
  }
});

const message = {
  to: 'test@example.invalid',
  url: 'https://example.invalid/api/auth/reset-password/token',
};

function interceptEmail(name: string) {
  env.RESEND_API_KEY = 're_test';
  env.EMAIL_FROM = 'sender@example.invalid';
  delete process.env.EMAIL_DELIVERY;
  const transport = mock(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    Response.json({ id: 'sent' }),
  );
  transport.mockResolvedValueOnce(Response.json({ name }, { status: 409 }));
  globalThis.fetch = Object.assign(transport, { preconnect: originalFetch.preconnect });
  return transport;
}

test('a concurrent delivery conflict retries the identical provider request', async () => {
  const transport = interceptEmail('concurrent_idempotent_requests');
  await sendPasswordResetEmail(message);
  expect(transport).toHaveBeenCalledTimes(2);
  const first = transport.mock.calls[0]?.[1];
  const second = transport.mock.calls[1]?.[1];
  expect(second?.body).toBe(first?.body);
  expect(new Headers(second?.headers).get('idempotency-key')).toBe(
    new Headers(first?.headers).get('idempotency-key'),
  );
});

test('a payload conflict is terminal and is never retried', async () => {
  const transport = interceptEmail('invalid_idempotent_request');
  expect(await rejection(sendPasswordResetEmail(message))).toMatchObject({ retryable: false });
  expect(transport).toHaveBeenCalledTimes(1);
});
