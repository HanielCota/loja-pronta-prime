import { afterAll, expect, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { POST } from '@/app/api/hotmart/webhook/route';
import { encryptHottok } from '@/features/hotmart/server/secret';
import { db } from '@/server/db';
import {
  hotmartEvents,
  hotmartProductMappings,
  hotmartPurchases,
  hotmartSettings,
  sellBridgeAccounts,
  user,
} from '@/server/db/schema';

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

test('a purchase queues the normalized CPF before responding and a refund removes it', async () => {
  const env = {
    SELLBRIDGE_AUTOMATIC_SETUP: 'on',
    SELLBRIDGE_DEV_API_KEY: 'sb_dev_test',
    SELLBRIDGE_BRIDGE_ORIGIN: 'https://sellbridge.example.invalid',
    SELLBRIDGE_BRIDGE_SECRET: 'b'.repeat(32),
    SELLBRIDGE_WEBHOOK_SECRET: 'w'.repeat(32),
  };
  const previousEnv = Object.keys(env).map((key) => [key, process.env[key]] as const);
  Object.assign(process.env, env);
  const productUcode = randomUUID();
  const transaction = randomUUID();
  const email = `${randomUUID()}@example.invalid`;
  const now = Date.now();
  const payload = {
    id: randomUUID(),
    event: 'PURCHASE_APPROVED',
    creation_date: now,
    version: '2.0.0',
    data: {
      buyer: { email, document: '529.982.247-25' },
      product: { ucode: productUcode },
      purchase: { transaction, order_date: now - 1000 },
    },
  };
  const refund = {
    ...payload,
    id: randomUUID(),
    event: 'PURCHASE_REFUNDED',
    creation_date: now + 1000,
  };
  const readQueue = () =>
    db.query.sellBridgeAccounts.findFirst({
      where: eq(sellBridgeAccounts.transaction, transaction),
    });

  try {
    await saveToken(originalToken);
    await db.insert(hotmartProductMappings).values({ productUcode, access: 'loja-pronta' });
    expect((await POST(delivery(JSON.stringify(payload)))).status).toBe(200);
    expect(await readQueue()).toMatchObject({ outcome: 'pending', pendingCpf: '52998224725' });
    expect((await POST(delivery(JSON.stringify(refund)))).status).toBe(200);
    expect(await readQueue()).toMatchObject({
      pendingCpf: null,
      lastError: 'no_loja_pronta_access',
    });
  } finally {
    for (const [key, value] of previousEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await db.delete(hotmartEvents).where(eq(hotmartEvents.productUcode, productUcode));
    await db.delete(hotmartPurchases).where(eq(hotmartPurchases.transaction, transaction));
    await db
      .delete(hotmartProductMappings)
      .where(eq(hotmartProductMappings.productUcode, productUcode));
    await db.delete(user).where(eq(user.email, email));
  }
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
