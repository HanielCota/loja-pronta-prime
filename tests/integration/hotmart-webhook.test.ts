import { afterAll, expect, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { readJourney } from '@/features/automatic-store/server/flow';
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

for (const previous of ['not sent', 'not found', 'already created']) {
  test(
    'a repurchase uses the active transaction and reconciles the first request when ' + previous,
    async () => {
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
      const calls: RequestInit[] = [];
      const send = async (_url: Parameters<typeof fetch>[0], options?: RequestInit) => {
        calls.push(options ?? {});
        if (previous !== 'not sent' && calls.length === 1) throw new TypeError('connection closed');
        if (previous === 'not found' && options?.method === 'GET')
          return Response.json({ code: 'not_found' }, { status: 404 });
        return Response.json({ data: { outcome: 'created', organizationId: 'org_1' } });
      };
      const fetcher = spyOn(globalThis, 'fetch').mockImplementation(
        Object.assign(send, { preconnect: fetch.preconnect }),
      );
      const readQueue = () =>
        db.query.sellBridgeAccounts.findFirst({
          where: eq(sellBridgeAccounts.transaction, transaction),
        });

      try {
        await saveToken(originalToken);
        await db.insert(hotmartProductMappings).values({ productUcode, access: 'loja-pronta' });
        expect((await POST(delivery(JSON.stringify(payload)))).status).toBe(200);
        expect(await readQueue()).toMatchObject({ outcome: 'pending', pendingCpf: '52998224725' });
        const subject = (await readQueue())!.userId;
        if (previous !== 'not sent') await readJourney(subject);
        expect((await POST(delivery(JSON.stringify(refund)))).status).toBe(200);
        expect(await readQueue()).toMatchObject({
          pendingCpf: null,
          lastError: 'no_loja_pronta_access',
        });
        const replacementTransaction = randomUUID();
        const next = {
          ...payload,
          id: randomUUID(),
          creation_date: now + 2000,
          data: {
            ...payload.data,
            purchase: { transaction: replacementTransaction, order_date: now - 500 },
          },
        };
        for (const message of [next, refund])
          expect((await POST(delivery(JSON.stringify(message)))).status).toBe(200);
        expect(
          await db.query.sellBridgeAccounts.findFirst({
            where: eq(sellBridgeAccounts.userId, subject),
          }),
        ).toMatchObject({
          transaction: replacementTransaction,
          pendingCpf: '52998224725',
          lastError: null,
        });
        expect((await readJourney(subject))?.account).toBe('created');
        const methods = calls.map((call) => call.method);
        if (previous === 'already created') {
          expect(methods).toEqual(['POST', 'GET']);
          return;
        }
        expect(methods).toEqual(previous === 'not sent' ? ['POST'] : ['POST', 'GET', 'POST']);
        expect(JSON.parse(String(calls.at(-1)?.body))).toMatchObject({
          purchase: { transaction: replacementTransaction, productUcode },
          cpf: '52998224725',
        });
        if (previous === 'not found')
          expect(new Headers(calls[2]?.headers).get('idempotency-key')).not.toBe(
            new Headers(calls[0]?.headers).get('idempotency-key'),
          );
      } finally {
        fetcher.mockRestore();
        for (const [key, value] of previousEnv) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
        await db.delete(hotmartEvents).where(eq(hotmartEvents.productUcode, productUcode));
        await db.delete(hotmartPurchases).where(eq(hotmartPurchases.productUcode, productUcode));
        await db
          .delete(hotmartProductMappings)
          .where(eq(hotmartProductMappings.productUcode, productUcode));
        await db.delete(user).where(eq(user.email, email));
      }
    },
  );
}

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
