import { afterAll, expect, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { POST } from '@/app/api/hotmart/webhook/route';
import { encryptHottok } from '@/features/hotmart/server/secret';
import { db } from '@/server/db';
import { hotmartEvents, hotmartSettings } from '@/server/db/schema';

const originalToken = randomUUID();
const replacement = randomUUID();
const eventId = randomUUID();

async function saveToken(token: string) {
  const encryptedHottok = encryptHottok(token);
  await db.insert(hotmartSettings).values({ id: 'main', encryptedHottok }).onConflictDoUpdate({
    target: hotmartSettings.id,
    set: { encryptedHottok },
  });
}

afterAll(async () => {
  await db.delete(hotmartEvents).where(eq(hotmartEvents.id, eventId));
  await db.delete(hotmartSettings).where(eq(hotmartSettings.id, 'main'));
  await db.$client.end();
});

function delivery(body: BodyInit, token = originalToken, signal?: AbortSignal) {
  return new Request('http://localhost/api/hotmart/webhook', {
    method: 'POST',
    headers: { 'x-hotmart-hottok': token },
    body,
    signal: signal ?? null,
  });
}

test('the webhook rejects an in-flight delivery after its token is replaced', async () => {
  await saveToken(originalToken);
  const payload = JSON.stringify({
    id: eventId,
    event: 'PURCHASE_APPROVED',
    creation_date: Date.now(),
    version: '2.0.0',
    data: {
      buyer: { email: 'hotmart-webhook-test@example.invalid' },
      product: { ucode: randomUUID() },
      purchase: { transaction: randomUUID(), order_date: Date.now() - 1000 },
    },
  });
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        await saveToken(replacement);
        controller.enqueue(new TextEncoder().encode(payload));
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  expect((await POST(delivery(body))).status).toBe(401);
  expect(
    await db.query.hotmartEvents.findFirst({ where: eq(hotmartEvents.id, eventId) }),
  ).toBeUndefined();

  const retried = await POST(delivery(payload, replacement));
  expect(retried.status).toBe(503);
  expect(await retried.json()).toEqual({ result: 'Produto sem acesso configurado.' });
  expect(
    await db.query.hotmartEvents.findFirst({ where: eq(hotmartEvents.id, eventId) }),
  ).toBeDefined();
});

test('an interrupted body read cancels the webhook stream', async () => {
  await saveToken(originalToken);
  const abort = new AbortController();
  const started = Promise.withResolvers<void>();
  const cancelled = Promise.withResolvers<void>();
  const body = new ReadableStream<Uint8Array>(
    { pull: () => started.resolve(), cancel: () => cancelled.resolve() },
    { highWaterMark: 0 },
  );
  const pending = POST(delivery(body, originalToken, abort.signal));
  try {
    expect(await Promise.race([started.promise.then(() => 'reading'), pending])).toBe('reading');
    abort.abort();
    expect((await pending).status).toBe(400);
    await cancelled.promise;
  } finally {
    abort.abort();
  }
});

test('a webhook body deadline cancels the read and returns a retryable status', async () => {
  await saveToken(originalToken);
  const controller = new AbortController();
  const deadline = spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
  const cancelled = Promise.withResolvers<void>();
  const body = new ReadableStream<Uint8Array>(
    {
      pull() {
        controller.abort(new DOMException('Test deadline', 'TimeoutError'));
      },
      cancel: () => cancelled.resolve(),
    },
    { highWaterMark: 0 },
  );
  try {
    expect((await POST(delivery(body))).status).toBe(503);
    expect(deadline).toHaveBeenCalledWith(10_000);
    await cancelled.promise;
  } finally {
    deadline.mockRestore();
  }
});
