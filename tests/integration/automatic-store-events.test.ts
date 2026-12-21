import { afterAll, expect, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, or } from 'drizzle-orm';
import {
  applySellBridgeEvent,
  SetupReceiptPendingError,
} from '@/features/automatic-store/server/apply-event';
import type { SellBridgeEvent } from '@/features/automatic-store/events';
import type { AutomaticSetupRequest } from '@/features/automatic-store/setup-products';
import {
  readJourney,
  startAutomaticSetup,
  retryStalledSetups,
} from '@/features/automatic-store/server/flow';
import { db } from '@/server/db';
import {
  manualProductGrants,
  sellBridgeAccounts,
  sellBridgeEventReceipts,
  sellBridgeOnboarding,
  sellBridgeSetupItems,
  session,
  user,
} from '@/server/db/schema';
import {
  approveStoreSetup,
  readStoreSetup,
  retryStoreSetup,
} from '@/features/automatic-store/server/approval';
import {
  readStoreAutopilot,
  saveStoreAutopilot,
} from '@/features/automatic-store/server/autopilot';
import { rejection } from '../support/rejection';

afterAll(() => db.$client.end());

/** An administrator with a live session: approvals and the autopilot check both in the write. */
async function createStaff(actor = { userId: randomUUID(), sessionId: randomUUID() }) {
  const { userId, sessionId } = actor;
  await db.insert(user).values({
    id: userId,
    email: `${userId}@example.invalid`,
    name: 'Suporte',
    role: 'admin',
    emailVerified: true,
    mustChangePassword: false,
  });
  await db.insert(session).values({
    id: sessionId,
    token: sessionId,
    userId,
    expiresAt: new Date(Date.now() + 600_000),
  });
  return actor;
}

test('a terminal event can be redelivered once the setup receipt exists', async () => {
  const subject = randomUUID();
  const setupId = randomUUID();
  const event: SellBridgeEvent = {
    id: randomUUID(),
    type: 'setup.completed',
    subject,
    data: { setupId, published: 1, failed: 0, skipped: 0 },
  };
  const forStudent = eq(sellBridgeOnboarding.userId, subject);

  try {
    await db
      .insert(user)
      .values({ id: subject, email: `${subject}@example.invalid`, name: 'Aluna' });
    await db.insert(sellBridgeOnboarding).values({
      userId: subject,
      connectionStatus: 'connected',
      setupStatus: 'sending',
    });

    expect(await rejection(applySellBridgeEvent(event))).toBeInstanceOf(SetupReceiptPendingError);
    await db
      .update(sellBridgeOnboarding)
      .set({ setupId, setupStatus: 'running' })
      .where(forStudent);
    expect(await applySellBridgeEvent(event)).toEqual({ fresh: true });
    expect(await applySellBridgeEvent(event)).toEqual({ fresh: false });
    expect(await db.query.sellBridgeOnboarding.findFirst({ where: forStudent })).toMatchObject({
      setupId,
      setupStatus: 'completed',
    });
  } finally {
    await db.delete(sellBridgeEventReceipts).where(eq(sellBridgeEventReceipts.eventId, event.id));
    await db.delete(user).where(eq(user.id, subject));
  }
});

test('setup retries send the saved request even when the original catalog is unavailable', async () => {
  const subject = randomUUID();
  const setupId = randomUUID();
  const event: SellBridgeEvent = {
    id: randomUUID(),
    type: 'setup.completed',
    subject,
    data: { setupId, published: 1, failed: 0, skipped: 0 },
  };
  const productId = randomUUID();
  const key = `auto-setup:${subject}:existing`;
  const forStudent = eq(sellBridgeOnboarding.userId, subject);
  const env = {
    SELLBRIDGE_AUTOMATIC_SETUP: 'on',
    SELLBRIDGE_DEV_API_KEY: 'sb_dev_test',
    SELLBRIDGE_BRIDGE_ORIGIN: 'https://sellbridge.example.invalid',
    SELLBRIDGE_BRIDGE_SECRET: 'b'.repeat(32),
    SELLBRIDGE_WEBHOOK_SECRET: 'w'.repeat(32),
  };
  const previousEnv = Object.keys(env).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, env);
  const calls: { body: BodyInit | null | undefined; key: string | null }[] = [];
  const send = async (url: Parameters<typeof fetch>[0], options: Parameters<typeof fetch>[1]) => {
    expect(String(url)).toBe('https://sellbridge.example.invalid/api/dev/v1/store-setups');
    calls.push({ body: options?.body, key: new Headers(options?.headers).get('Idempotency-Key') });
    if (calls.length === 2)
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new TypeError('connection closed'));
          },
        }),
        { status: 201 },
      );
    return calls.length === 1
      ? Response.json({ code: 'unavailable' }, { status: 503 })
      : Response.json({
          data: { setupId, status: 'queued', products: [{ productId, status: 'queued' }] },
        });
  };
  const fetcher = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(send, { preconnect: fetch.preconnect }),
  );

  try {
    const now = new Date();
    await db
      .insert(user)
      .values({ id: subject, email: `${subject}@example.invalid`, name: 'Aluna' });
    await db.insert(manualProductGrants).values({ userId: subject, product: 'loja-pronta' });
    await db.insert(sellBridgeAccounts).values({
      userId: subject,
      outcome: 'created',
      ownerConfirmedAt: now,
      transaction: randomUUID(),
      productUcode: 'store',
      purchasedAt: now,
    });
    await db.insert(sellBridgeOnboarding).values({
      userId: subject,
      niche: 'Casa',
      publishAuthorizedAt: now,
      connectionStatus: 'connected',
      // Já aprovada pelo suporte: este teste confere só as repetições do envio.
      approvedAt: now,
      setupRequest: {
        key,
        body: {
          subject,
          supplierId: randomUUID(),
          mode: 'automatic',
          products: [{ productId, priceCents: 1000, title: 'Produto', description: 'Descrição' }],
        },
      },
    });

    await startAutomaticSetup(subject);
    await startAutomaticSetup(subject);
    expect(await db.query.sellBridgeOnboarding.findFirst({ where: forStudent })).toMatchObject({
      setupStatus: null,
      setupError: 'unavailable',
    });
    expect(await rejection(applySellBridgeEvent(event))).toBeInstanceOf(SetupReceiptPendingError);
    await retryStalledSetups();
    expect(calls).toHaveLength(3);
    expect(calls[2]).toEqual(calls[0]!);
    expect(calls[0]?.key).toBe(key);
    expect(calls[1]).toEqual(calls[0]!);
    expect(await db.query.sellBridgeOnboarding.findFirst({ where: forStudent })).toMatchObject({
      setupId,
      setupStatus: 'running',
      setupRequest: null,
    });
    expect(await applySellBridgeEvent(event)).toEqual({ fresh: true });
    expect(await applySellBridgeEvent(event)).toEqual({ fresh: false });
    expect(
      (await db.query.sellBridgeOnboarding.findFirst({ where: forStudent }))?.setupStatus,
    ).toBe('completed');
  } finally {
    fetcher.mockRestore();
    for (const [name, value] of previousEnv) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await db.delete(sellBridgeEventReceipts).where(eq(sellBridgeEventReceipts.eventId, event.id));
    await db.delete(sellBridgeSetupItems).where(eq(sellBridgeSetupItems.setupId, setupId));
    await db.delete(user).where(eq(user.id, subject));
  }
});

test('a buyer without a SellBridge account is enrolled on her first visit', async () => {
  const subject = randomUUID();
  const env = {
    SELLBRIDGE_AUTOMATIC_SETUP: 'on',
    SELLBRIDGE_DEV_API_KEY: 'sb_dev_test',
    SELLBRIDGE_BRIDGE_ORIGIN: 'https://sellbridge.example.invalid',
    SELLBRIDGE_BRIDGE_SECRET: 'b'.repeat(32),
    SELLBRIDGE_WEBHOOK_SECRET: 'w'.repeat(32),
  };
  const previousEnv = Object.keys(env).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, env);
  const bodies: unknown[] = [];
  const send = async (url: Parameters<typeof fetch>[0], options: Parameters<typeof fetch>[1]) => {
    expect(String(url)).toBe('https://sellbridge.example.invalid/api/dev/v1/accounts');
    bodies.push(JSON.parse(String(options?.body)));
    return Response.json({ data: { outcome: 'created', organizationId: 'org_1' } });
  };
  const fetcher = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(send, { preconnect: fetch.preconnect }),
  );

  try {
    await db
      .insert(user)
      .values({ id: subject, email: `${subject}@example.invalid`, name: 'Aluna' });
    // Sem acesso, nada é criado: a aluna continua fora do caminho automático.
    expect((await readJourney(subject))?.account).toBeNull();
    expect(bodies).toHaveLength(0);

    await db.insert(manualProductGrants).values({ userId: subject, product: 'loja-pronta' });
    expect(await readJourney(subject)).toMatchObject({ account: 'created', step: 'terms' });
    expect(bodies).toEqual([
      expect.objectContaining({
        subject,
        purchase: expect.objectContaining({
          transaction: `manual-grant:${subject}`,
          productUcode: 'manual-grant',
        }),
      }),
    ]);
  } finally {
    fetcher.mockRestore();
    for (const [name, value] of previousEnv) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await db.delete(user).where(eq(user.id, subject));
  }
});

test('an early account.confirmed survives a late HTTP response without an organization', async () => {
  const subject = randomUUID();
  const env = {
    SELLBRIDGE_AUTOMATIC_SETUP: 'on',
    SELLBRIDGE_DEV_API_KEY: 'sb_dev_test',
    SELLBRIDGE_BRIDGE_ORIGIN: 'https://sellbridge.example.invalid',
    SELLBRIDGE_BRIDGE_SECRET: 'b'.repeat(32),
    SELLBRIDGE_WEBHOOK_SECRET: 'w'.repeat(32),
  };
  const previousEnv = Object.keys(env).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, env);
  const event: SellBridgeEvent = {
    id: randomUUID(),
    type: 'account.confirmed',
    subject,
    data: { organizationId: 'org_1', confirmedAt: '2026-12-11T09:25:00.000Z' },
  };
  const send = async (url: Parameters<typeof fetch>[0]) => {
    expect(String(url)).toBe('https://sellbridge.example.invalid/api/dev/v1/accounts');
    await applySellBridgeEvent(event);
    return Response.json({
      data: { outcome: 'linked_by_email', organizationId: null, ownerConfirmed: false },
    });
  };
  const fetcher = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(send, { preconnect: fetch.preconnect }),
  );

  try {
    await db
      .insert(user)
      .values({ id: subject, email: `${subject}@example.invalid`, name: 'Aluna' });
    await db.insert(manualProductGrants).values({ userId: subject, product: 'loja-pronta' });
    expect(await readJourney(subject)).toMatchObject({ account: 'linked_by_email', step: 'terms' });
    expect(await applySellBridgeEvent(event)).toEqual({ fresh: false });
    expect(
      await db.query.sellBridgeAccounts.findFirst({
        where: eq(sellBridgeAccounts.userId, subject),
      }),
    ).toMatchObject({
      organizationId: 'org_1',
      ownerConfirmedAt: new Date(event.data.confirmedAt),
    });
  } finally {
    fetcher.mockRestore();
    for (const [name, value] of previousEnv) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await db.delete(sellBridgeEventReceipts).where(eq(sellBridgeEventReceipts.eventId, event.id));
    await db.delete(user).where(eq(user.id, subject));
  }
});

test('account.confirmed stores the organization of an account linked without one', async () => {
  const subject = randomUUID();
  const linked: SellBridgeEvent = {
    id: randomUUID(),
    type: 'account.linked',
    subject,
    data: { organizationId: null, via: 'email' },
  };
  const confirmed: SellBridgeEvent = {
    id: randomUUID(),
    type: 'account.confirmed',
    subject,
    data: { organizationId: 'org_linked', confirmedAt: '2026-12-11T09:25:00.000Z' },
  };
  const forStudent = eq(sellBridgeAccounts.userId, subject);

  try {
    await db
      .insert(user)
      .values({ id: subject, email: `${subject}@example.invalid`, name: 'Aluna' });
    await db.insert(sellBridgeAccounts).values({
      userId: subject,
      transaction: `tx-${subject}`,
      productUcode: 'loja-pronta',
      purchasedAt: new Date('2026-12-10T12:00:00.000Z'),
    });

    await applySellBridgeEvent(linked);
    await applySellBridgeEvent(confirmed);

    expect(await db.query.sellBridgeAccounts.findFirst({ where: forStudent })).toMatchObject({
      outcome: 'linked_by_email',
      organizationId: 'org_linked',
      ownerConfirmedAt: new Date('2026-12-11T09:25:00.000Z'),
    });
  } finally {
    await db
      .delete(sellBridgeEventReceipts)
      .where(
        or(
          eq(sellBridgeEventReceipts.eventId, linked.id),
          eq(sellBridgeEventReceipts.eventId, confirmed.id),
        ),
      );
    await db.delete(user).where(eq(user.id, subject));
  }
});

test('a late account.linked keeps the organization and confirmation already stored', async () => {
  const subject = randomUUID();
  const confirmed: SellBridgeEvent = {
    id: randomUUID(),
    type: 'account.confirmed',
    subject,
    data: { organizationId: 'org_early', confirmedAt: '2026-12-11T09:25:00.000Z' },
  };
  // SellBridge retries an account.linked it got refused for, so it can land after the confirmation.
  const lateLinked: SellBridgeEvent = {
    id: randomUUID(),
    type: 'account.linked',
    subject,
    data: { organizationId: null, via: 'cpf' },
  };
  const forStudent = eq(sellBridgeAccounts.userId, subject);

  try {
    await db
      .insert(user)
      .values({ id: subject, email: `${subject}@example.invalid`, name: 'Aluna' });
    await db.insert(sellBridgeAccounts).values({
      userId: subject,
      transaction: `tx-${subject}`,
      productUcode: 'loja-pronta',
      purchasedAt: new Date('2026-12-10T12:00:00.000Z'),
    });

    await applySellBridgeEvent(confirmed);
    await applySellBridgeEvent(lateLinked);

    expect(await db.query.sellBridgeAccounts.findFirst({ where: forStudent })).toMatchObject({
      outcome: 'linked_by_cpf',
      organizationId: 'org_early',
      ownerConfirmedAt: new Date('2026-12-11T09:25:00.000Z'),
    });
  } finally {
    await db
      .delete(sellBridgeEventReceipts)
      .where(
        or(
          eq(sellBridgeEventReceipts.eventId, confirmed.id),
          eq(sellBridgeEventReceipts.eventId, lateLinked.id),
        ),
      );
    await db.delete(user).where(eq(user.id, subject));
  }
});

test('a built setup waits for support until approval or the autopilot sends it', async () => {
  const subjects = [randomUUID(), randomUUID()] as const;
  const env = {
    SELLBRIDGE_AUTOMATIC_SETUP: 'on',
    SELLBRIDGE_DEV_API_KEY: 'sb_dev_test',
    SELLBRIDGE_BRIDGE_ORIGIN: 'https://sellbridge.example.invalid',
    SELLBRIDGE_BRIDGE_SECRET: 'b'.repeat(32),
    SELLBRIDGE_WEBHOOK_SECRET: 'w'.repeat(32),
  };
  const previousEnv = Object.keys(env).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, env);
  const sent: string[] = [];
  const setupIds: string[] = [];
  const send = async (url: Parameters<typeof fetch>[0], options: Parameters<typeof fetch>[1]) => {
    expect(String(url)).toBe('https://sellbridge.example.invalid/api/dev/v1/store-setups');
    const body = JSON.parse(String(options?.body)) as {
      subject: string;
      products: { productId: string }[];
    };
    sent.push(body.subject);
    const setupId = randomUUID();
    setupIds.push(setupId);
    return Response.json({
      data: {
        setupId,
        status: 'queued',
        products: body.products.map((product) => ({
          productId: product.productId,
          status: 'queued',
        })),
      },
    });
  };
  const fetcher = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(send, { preconnect: fetch.preconnect }),
  );
  const previousAutopilot = await readStoreAutopilot();
  const staff = { userId: randomUUID(), sessionId: randomUUID() };

  try {
    const now = new Date();
    for (const subject of subjects) {
      await db
        .insert(user)
        .values({ id: subject, email: `${subject}@example.invalid`, name: 'Aluna' });
      await db.insert(manualProductGrants).values({ userId: subject, product: 'loja-pronta' });
      await db.insert(sellBridgeAccounts).values({
        userId: subject,
        outcome: 'created',
        ownerConfirmedAt: now,
        transaction: randomUUID(),
        productUcode: 'store',
        purchasedAt: now,
      });
      await db.insert(sellBridgeOnboarding).values({
        userId: subject,
        publishAuthorizedAt: now,
        connectionStatus: 'connected',
        setupRequest: {
          key: `auto-setup:${subject}:existing`,
          body: {
            subject,
            supplierId: randomUUID(),
            mode: 'automatic',
            products: [
              { productId: randomUUID(), priceCents: 1000, title: 'Produto', description: 'Texto' },
            ],
          },
        },
      });
    }
    await createStaff(staff);
    await saveStoreAutopilot(false, staff);

    // Sem o piloto, nada vai ao SellBridge: as duas lojas esperam o suporte.
    for (const subject of subjects) await startAutomaticSetup(subject);
    await retryStalledSetups();
    expect(sent).toHaveLength(0);
    expect(await setupStatusOf(subjects[0])).toBe('awaiting_approval');
    expect(await setupStatusOf(subjects[1])).toBe('awaiting_approval');

    // A aprovação manda só aquela loja, com quem aprovou guardado.
    // Aprova a versão que a tela mostrou; outra versão não vale.
    const revision = (await readStoreSetup(subjects[0]))?.requestRevision ?? '';
    expect(await approveStoreSetup(subjects[0], staff, '0'.repeat(32))).toBe('changed');
    expect(sent).toHaveLength(0);
    expect(await approveStoreSetup(subjects[0], staff, revision)).toBe('approved');
    expect(sent).toEqual([subjects[0]]);
    expect(await setupStatusOf(subjects[0])).toBe('running');
    expect(
      await db.query.sellBridgeOnboarding.findFirst({
        where: eq(sellBridgeOnboarding.userId, subjects[0]),
      }),
    ).toMatchObject({ approvedBy: staff.userId });
    // Aprovar de novo não manda outra vez.
    expect(await approveStoreSetup(subjects[0], staff, revision)).toBe('unavailable');

    // Ligar o piloto solta a loja que ainda esperava.
    await saveStoreAutopilot(true, staff);
    await retryStalledSetups();
    expect(sent).toEqual([subjects[0], subjects[1]]);
    expect(await setupStatusOf(subjects[1])).toBe('running');
  } finally {
    fetcher.mockRestore();
    await saveStoreAutopilot(previousAutopilot, staff).catch(() => undefined);
    for (const [name, value] of previousEnv) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    for (const setupId of setupIds) {
      await db.delete(sellBridgeSetupItems).where(eq(sellBridgeSetupItems.setupId, setupId));
    }
    await db
      .delete(user)
      .where(or(eq(user.id, subjects[0]), eq(user.id, subjects[1]), eq(user.id, staff.userId)));
  }
});

async function setupStatusOf(subject: string) {
  const row = await db.query.sellBridgeOnboarding.findFirst({
    where: eq(sellBridgeOnboarding.userId, subject),
  });
  return row?.setupStatus;
}

test('a failed setup retries with a new key and without the products already published', async () => {
  const subject = randomUUID();
  const actor = { userId: randomUUID(), sessionId: randomUUID() };
  const oldSetupId = randomUUID();
  const [published, missing] = [randomUUID(), randomUUID()];
  const env = {
    SELLBRIDGE_AUTOMATIC_SETUP: 'on',
    SELLBRIDGE_DEV_API_KEY: 'sb_dev_test',
    SELLBRIDGE_BRIDGE_ORIGIN: 'https://sellbridge.example.invalid',
    SELLBRIDGE_BRIDGE_SECRET: 'b'.repeat(32),
    SELLBRIDGE_WEBHOOK_SECRET: 'w'.repeat(32),
  };
  const previousEnv = Object.keys(env).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, env);
  const calls: { key: string | null; products: string[] }[] = [];
  const newSetupId = randomUUID();
  const send = async (url: Parameters<typeof fetch>[0], options: Parameters<typeof fetch>[1]) => {
    expect(String(url)).toBe('https://sellbridge.example.invalid/api/dev/v1/store-setups');
    const body = JSON.parse(String(options?.body)) as { products: { productId: string }[] };
    calls.push({
      key: new Headers(options?.headers).get('Idempotency-Key'),
      products: body.products.map((product) => product.productId),
    });
    return Response.json({
      data: {
        setupId: newSetupId,
        status: 'queued',
        products: body.products.map((product) => ({
          productId: product.productId,
          status: 'queued',
        })),
      },
    });
  };
  const fetcher = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(send, { preconnect: fetch.preconnect }),
  );
  const previousAutopilot = await readStoreAutopilot();
  const oldKey = `auto-setup:${subject}:existing`;
  // O mesmo pedido completo, como uma montagem refeita pelo modelo traria de novo.
  const sentBody: AutomaticSetupRequest = {
    subject,
    supplierId: randomUUID(),
    mode: 'automatic',
    products: [published, missing].map((productId) => ({
      productId,
      priceCents: 1000,
      title: 'Produto',
      description: 'Texto',
    })),
  };

  try {
    const now = new Date();
    await db
      .insert(user)
      .values({ id: subject, email: `${subject}@example.invalid`, name: 'Aluna' });
    await createStaff(actor);
    await saveStoreAutopilot(false, actor);
    await db.insert(manualProductGrants).values({ userId: subject, product: 'loja-pronta' });
    await db.insert(sellBridgeAccounts).values({
      userId: subject,
      outcome: 'created',
      ownerConfirmedAt: now,
      transaction: randomUUID(),
      productUcode: 'store',
      purchasedAt: now,
    });
    await db.insert(sellBridgeOnboarding).values({
      userId: subject,
      publishAuthorizedAt: now,
      connectionStatus: 'connected',
      setupId: oldSetupId,
      setupStatus: 'failed',
      setupError: 'shopee_error',
      setupRequest: { key: oldKey, body: sentBody },
    });
    await db.insert(sellBridgeSetupItems).values([
      { setupId: oldSetupId, productId: published, title: 'Produto', status: 'published' },
      { setupId: oldSetupId, productId: missing, title: 'Produto', status: 'failed' },
    ]);

    // Mesmo com o piloto desligado, quem clica em "Tentar de novo" já decidiu: vai direto.
    expect(await retryStoreSetup(subject, actor)).toBe('retried');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.products).toEqual([missing]);
    expect(calls[0]?.key).not.toBe(oldKey);
    expect(calls[0]?.key).toStartWith(`auto-setup:${subject}:retry:`);
    expect(
      await db.query.sellBridgeOnboarding.findFirst({
        where: eq(sellBridgeOnboarding.userId, subject),
      }),
    ).toMatchObject({
      setupId: newSetupId,
      setupStatus: 'running',
      setupError: null,
      approvedBy: actor.userId,
    });
    // A loja já não está mais com falha: clicar de novo não manda outra vez.
    expect(await retryStoreSetup(subject, actor)).toBe('unavailable');
    expect(calls).toHaveLength(1);

    // A segunda montagem também falha depois de publicar o que faltava. A próxima tentativa
    // lembra o que a primeira publicou: os dois já estão na Shopee e nada é enviado de novo.
    await db
      .update(sellBridgeSetupItems)
      .set({ status: 'published' })
      .where(eq(sellBridgeSetupItems.setupId, newSetupId));
    await db
      .update(sellBridgeOnboarding)
      .set({ setupStatus: 'failed', setupRequest: { key: oldKey, body: sentBody } })
      .where(eq(sellBridgeOnboarding.userId, subject));
    expect(await retryStoreSetup(subject, actor)).toBe('nothing_left');
    expect(calls).toHaveLength(1);
  } finally {
    fetcher.mockRestore();
    await saveStoreAutopilot(previousAutopilot, actor).catch(() => undefined);
    for (const [name, value] of previousEnv) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await db
      .delete(sellBridgeSetupItems)
      .where(
        or(
          eq(sellBridgeSetupItems.setupId, oldSetupId),
          eq(sellBridgeSetupItems.setupId, newSetupId),
        ),
      );
    await db.delete(user).where(or(eq(user.id, subject), eq(user.id, actor.userId)));
  }
});
