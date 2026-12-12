import { afterAll, beforeAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  user,
  session,
  assistantJobs,
  studentExperiences,
  stores,
  studentProducts,
  manualProductGrants,
  shopeeAuthorizationStates,
  shopeeConnections,
} from '@/server/db/schema';
import {
  parseManualShopeeCallback,
  shopeeConfigurationSchema,
} from '@/features/shopee/authorization';
import {
  advanceToShopeeConnection,
  advanceWithShopeeConnection,
  beginShopeeAuthorization,
  finishShopeeAuthorization,
  getShopeeAuthorizationOrigin,
  getShopeeStatus,
  guardShopeeWrites,
  hasShopeeConnection,
  readShopeeAccess,
  removeShopeeConnection,
  renewExpiringShopeeConnections,
} from '@/features/shopee/server/connection';
import { readShopeeResource } from '@/features/shopee/server/resources';
import { z } from 'zod';
import { visitRuleFor } from '@/features/staff/visit-rules';
import { pruneExpiredAuthRows } from '@/features/auth/server/maintenance';
import { shopeeLockKey } from '@/lib/shopee-protocol';
import { rejection } from '../support/rejection';

const userId = randomUUID();
const otherUser = randomUUID();
const config = shopeeConfigurationSchema.parse({
  SHOPEE_ENABLED: 'true',
  SHOPEE_PARTNER_ID: '123',
  SHOPEE_PARTNER_KEY: 'test-key',
  SHOPEE_TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32),
});
beforeAll(async () => {
  for (const id of [userId, otherUser]) {
    await addAccount(id);
    await db.insert(stores).values({ userId: id, phase: 4 });
    await db.insert(studentProducts).values({ userId: id, product: 'loja-pronta' });
    await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta' });
  }
});
afterAll(async () => {
  for (const id of [userId, otherUser]) {
    await db.delete(user).where(eq(user.id, id));
  }

  await db.$client.end();
});
const transport = (handler: (init: RequestInit) => Response | Promise<Response>) =>
  ((_url: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(handler(init ?? {}))) as typeof fetch;
const tokens = (value = 'test-access') =>
  Response.json({
    error: '',
    access_token: value,
    refresh_token: `${value}-refresh`,
    expire_in: 3600,
  });
const accepted = transport(() => tokens());
const sessionId = (id: string) => `session-${id}`;
async function addAccount(id: string) {
  await db.insert(user).values({
    id,
    name: 'Shopee fixture',
    email: `${id}@example.invalid`,
    mustChangePassword: false,
  });
  await addSession(id, sessionId(id));
}

async function addSession(id: string, sid: string) {
  await db.insert(session).values({
    id: sid,
    userId: id,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + 3_600_000),
  });
}

function authorizationUrl(value: string | null) {
  if (!value) {
    throw new Error('The fixture could not start Shopee authorization.');
  }

  return new URL(value);
}

const state = async (id = userId, settings = config) =>
  authorizationUrl(
    await beginShopeeAuthorization(id, sessionId(id), settings, 'https://example.invalid'),
  ).searchParams.get('state')!;
const callback = (value: string, id = userId) => ({
  userId: id,
  sessionId: sessionId(id),
  state: value,
  kind: 'authorize' as const,
  code: 'test-code',
  shopId: 987123456,
});

test('starting authorization after sign-out preserves the previous intent', async () => {
  const id = randomUUID();
  await addAccount(id);
  try {
    await db.insert(stores).values({ userId: id, phase: 4 });
    await db.insert(studentProducts).values({ userId: id, product: 'loja-pronta' });
    await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta' });
    const previous = await state(id);
    const secondSession = `second-${id}`;
    await addSession(id, secondSession);
    await db.delete(session).where(eq(session.id, secondSession));
    expect(
      await beginShopeeAuthorization(id, secondSession, config, 'https://example.invalid'),
    ).toBeNull();
    const intents = await db
      .select()
      .from(shopeeAuthorizationStates)
      .where(eq(shopeeAuthorizationStates.userId, id));
    expect(intents).toHaveLength(1);
    expect(intents[0]?.consumedAt).toBeNull();
    expect(await getShopeeAuthorizationOrigin(id, sessionId(id), previous)).toBe('loja-pronta');
  } finally {
    await db.delete(user).where(eq(user.id, id));
  }
});

test('a Zé-only SLL account can start and finish the store connection', async () => {
  const id = randomUUID();
  await addAccount(id);
  try {
    await db.insert(studentProducts).values({ userId: id, product: 'sll' });
    await db.insert(manualProductGrants).values({ userId: id, product: 'sll' });
    await db.insert(studentExperiences).values({ userId: id, expert: 'ze', manualExpert: 'ze' });
    const pending = authorizationUrl(
      await beginShopeeAuthorization(id, sessionId(id), config, 'https://example.invalid', 'sll'),
    ).searchParams.get('state')!;
    expect(
      await finishShopeeAuthorization(
        { ...callback(pending, id), shopId: 987123480 },
        config,
        accepted,
      ),
    ).toBe('connected');
    expect(await hasShopeeConnection(id, config)).toBe(true);
  } finally {
    await db.delete(user).where(eq(user.id, id));
  }
});

test('authorization maintenance removes expired states and preserves current return origins', async () => {
  const id = randomUUID();
  await addAccount(id);
  try {
    await db.insert(stores).values({ userId: id, phase: 4 });
    await db.insert(studentProducts).values({ userId: id, product: 'loja-pronta' });
    await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta' });
    const old = await state(id);
    await db
      .update(shopeeAuthorizationStates)
      .set({ expiresAt: new Date(0) })
      .where(eq(shopeeAuthorizationStates.userId, id));
    const current = await state(id);
    expect(await getShopeeAuthorizationOrigin(id, sessionId(id), old)).toBe('loja-pronta');
    await pruneExpiredAuthRows();
    expect(await getShopeeAuthorizationOrigin(id, sessionId(id), old)).toBeNull();
    expect(await getShopeeAuthorizationOrigin(id, sessionId(id), current)).toBe('loja-pronta');
  } finally {
    await db.delete(user).where(eq(user.id, id));
  }
});

test('an unknown callback state is refused without waiting for the account or shop locks', async () => {
  const blocker = await db.$client.connect();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await blocker.query('begin');
    await blocker.query('select pg_advisory_xact_lock($1::bigint)', [
      shopeeLockKey(`shopee:shop:${callback('').shopId}`),
    ]);
    await blocker.query('select pg_advisory_xact_lock(hashtext($1))', [`shopee:user:${userId}`]);
    let calls = 0;
    const result = finishShopeeAuthorization(
      callback('ef'.repeat(32)),
      config,
      transport(() => {
        calls++;
        return tokens();
      }),
    );
    try {
      const deadline = new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(
          () => reject(new Error('The callback waited for an authorization lock.')),
          2000,
        );
      });
      expect(await Promise.race([result, deadline])).toBe('expired');
      expect(calls).toBe(0);
    } finally {
      clearTimeout(timeout);
      await blocker.query('rollback');
      await result;
    }
  } finally {
    blocker.release();
  }
});

test.each(['expired', 'removed'] as const)(
  'a callback whose claimed state is %s during the provider call cannot save the connection',
  async (change) => {
    const id = randomUUID();
    await addAccount(id);
    let pending: ReturnType<typeof finishShopeeAuthorization> | undefined;
    const release = Promise.withResolvers<Response>();
    try {
      await db.insert(stores).values({ userId: id, phase: 4 });
      await db.insert(studentProducts).values({ userId: id, product: 'loja-pronta' });
      await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta' });
      const input = { ...callback(await state(id), id), shopId: 987123499 };
      const started = Promise.withResolvers<void>();
      pending = finishShopeeAuthorization(
        input,
        config,
        transport(() => {
          started.resolve();
          return release.promise;
        }),
      );
      void pending.catch(() => {});
      expect(await Promise.race([started.promise.then(() => 'started'), pending])).toBe('started');
      const scope = eq(shopeeAuthorizationStates.userId, id);
      if (change === 'expired') {
        await db
          .update(shopeeAuthorizationStates)
          .set({ expiresAt: new Date(0) })
          .where(scope);
      } else {
        await db.delete(shopeeAuthorizationStates).where(scope);
      }

      release.resolve(tokens());
      expect(await pending).toBe('expired');
      expect(
        await db.select().from(shopeeConnections).where(eq(shopeeConnections.userId, id)),
      ).toEqual([]);
      expect(await db.select().from(assistantJobs).where(eq(assistantJobs.userId, id))).toEqual([]);
      expect((await db.select().from(stores).where(eq(stores.userId, id)))[0]?.phase).toBe(4);
    } finally {
      release.resolve(tokens());
      await pending?.catch(() => {});
      await db.delete(user).where(eq(user.id, id));
    }
  },
  15_000,
);

test('store setup advances only for the current member and only from the expected phase', async () => {
  const id = randomUUID();
  const actor = { userId: id, sessionId: sessionId(id) };
  await addAccount(id);
  try {
    await db.insert(stores).values({ userId: id, phase: 3 });
    await db.insert(studentProducts).values({ userId: id, product: 'loja-pronta' });
    await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta' });
    expect(visitRuleFor('continueWithConnectedShopee').kind).toBe('blocked');
    expect(await advanceToShopeeConnection({ ...actor, sessionId: 'missing' })).toBe(false);
    expect(await advanceToShopeeConnection(actor)).toBe(true);
    expect(await advanceToShopeeConnection(actor)).toBe(false);

    const pending = { ...callback(await state(id), id), shopId: 987123462 };
    expect(await finishShopeeAuthorization(pending, config, accepted)).toBe('connected');
    await db.update(stores).set({ phase: 4 }).where(eq(stores.userId, id));
    const never = transport(() => {
      throw new Error('An active local connection should not need a token refresh.');
    });
    expect(await advanceWithShopeeConnection(actor, config, never)).toBe(true);
    expect(await advanceWithShopeeConnection(actor, config, never)).toBe(true);
    expect(
      await advanceWithShopeeConnection(actor, { ...config, SHOPEE_ENVIRONMENT: 'sandbox' }, never),
    ).toBe(false);
    expect((await db.select().from(stores).where(eq(stores.userId, id)))[0]?.phase).toBe(5);
  } finally {
    await db.delete(user).where(eq(user.id, id));
  }
});

test('a disconnect waiting for the connection lock rechecks the initiating session', async () => {
  const id = randomUUID();
  await addAccount(id);
  const blocker = await db.$client.connect();
  try {
    await db.insert(stores).values({ userId: id, phase: 4 });
    await db.insert(studentProducts).values({ userId: id, product: 'loja-pronta' });
    await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta' });
    const pending = { ...callback(await state(id), id), shopId: 987123462 };
    expect(await finishShopeeAuthorization(pending, config, accepted)).toBe('connected');
    const next = await state(id);
    await blocker.query('begin');
    await blocker.query('select pg_advisory_xact_lock($1::bigint)', [
      shopeeLockKey(`shopee:user:${id}`),
    ]);
    const removal = removeShopeeConnection(id, config, {
      initiatingSession: { sessionId: sessionId(id), product: 'loja-pronta' },
    });
    try {
      await db.delete(session).where(eq(session.id, sessionId(id)));
    } finally {
      await blocker.query('rollback');
      await removal;
    }

    expect(await removal).toBe(false);
    expect(await hasShopeeConnection(id, config)).toBe(true);
    expect(await getShopeeAuthorizationOrigin(id, sessionId(id), next)).toBe('loja-pronta');
    const states = await db
      .select()
      .from(shopeeAuthorizationStates)
      .where(eq(shopeeAuthorizationStates.userId, id));
    expect(states.filter(({ consumedAt }) => consumedAt === null)).toHaveLength(1);
  } finally {
    blocker.release();
    await db.delete(user).where(eq(user.id, id));
  }
});

test.each(['revoked session', 'disconnected shop', 'replaced authorization'] as const)(
  'continuing to products refuses a %s after refreshing the token',
  async (scenario) => {
    const id = randomUUID();
    const actor = { userId: id, sessionId: sessionId(id) };
    await addAccount(id);
    const blocker = await db.$client.connect();
    try {
      await db.insert(stores).values({ userId: id, phase: 4 });
      await db.insert(studentProducts).values({ userId: id, product: 'loja-pronta' });
      await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta' });
      expect(
        await finishShopeeAuthorization(
          { ...callback(await state(id), id), shopId: 987123462 },
          config,
          accepted,
        ),
      ).toBe('connected');
      await db.update(stores).set({ phase: 4 }).where(eq(stores.userId, id));
      await db
        .update(shopeeConnections)
        .set({ accessTokenExpiresAt: new Date(0) })
        .where(eq(shopeeConnections.userId, id));
      const reserved = Promise.withResolvers<void>();
      const advance = advanceWithShopeeConnection(
        actor,
        config,
        transport(async () => {
          try {
            // Hold the final access check while the refresh commits and the connection changes.
            await blocker.query('begin');
            await blocker.query('select pg_advisory_xact_lock(hashtext($1))', [id]);
            reserved.resolve();
            return tokens('rotated');
          } catch (error) {
            reserved.reject(error);
            throw error;
          }
        }),
      );
      try {
        await Promise.race([
          reserved.promise,
          advance.then(() => {
            throw new Error('The token refresh was not reached.');
          }),
        ]);
        if (scenario === 'revoked session') {
          await db.delete(session).where(eq(session.id, actor.sessionId));
        } else if (scenario === 'disconnected shop') {
          await removeShopeeConnection(id, config);
        } else {
          await readShopeeAccess(id, config, accepted);
          await db
            .update(shopeeConnections)
            .set({ authorizationId: randomUUID() })
            .where(eq(shopeeConnections.userId, id));
        }
      } finally {
        await blocker.query('rollback');
        await advance;
      }

      expect(await advance).toBe(false);
      expect((await db.select().from(stores).where(eq(stores.userId, id)))[0]?.phase).toBe(4);
    } finally {
      blocker.release();
      await db.delete(user).where(eq(user.id, id));
    }
  },
);

test('SLL conecta sem Loja Pronta e não avança uma montagem existente', async () => {
  const id = randomUUID();
  await addAccount(id);
  try {
    await db.insert(studentProducts).values({ userId: id, product: 'sll' });
    await db.insert(manualProductGrants).values({ userId: id, product: 'sll' });
    const authorize = async () => {
      const url = authorizationUrl(
        await beginShopeeAuthorization(id, sessionId(id), config, 'https://example.invalid', 'sll'),
      );
      return { ...callback(url.searchParams.get('state')!, id), shopId: 987123459 };
    };
    expect(await finishShopeeAuthorization(await authorize(), config, accepted)).toBe('connected');
    expect(await db.select().from(stores).where(eq(stores.userId, id))).toHaveLength(0);
    await db.insert(stores).values({ userId: id, phase: 4 });
    await db.insert(studentProducts).values({ userId: id, product: 'loja-pronta' });
    await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta' });
    expect(await finishShopeeAuthorization(await authorize(), config, accepted)).toBe('connected');
    expect((await db.select().from(stores).where(eq(stores.userId, id)))[0]?.phase).toBe(4);
    const pending = await authorize();
    await db.delete(studentProducts).where(eq(studentProducts.userId, id));
    let calls = 0;
    expect(
      await finishShopeeAuthorization(
        pending,
        config,
        transport(() => {
          calls++;
          return tokens();
        }),
      ),
    ).toBe('expired');
    expect(calls).toBe(0);
  } finally {
    await db.delete(user).where(eq(user.id, id));
  }
});

test('dona, sessão, aplicativo e validade são conferidos antes de usar o código', async () => {
  const value = await state();
  let calls = 0;
  const never = transport(() => {
    calls++;
    throw new Error('Não deveria chamar API.');
  });
  expect(await finishShopeeAuthorization(callback(value, otherUser), config, never)).toBe(
    'expired',
  );
  expect(
    await finishShopeeAuthorization({ ...callback(value), sessionId: 'other' }, config, never),
  ).toBe('expired');
  expect(
    await finishShopeeAuthorization(callback(value), { ...config, SHOPEE_PARTNER_ID: 999 }, never),
  ).toBe('expired');
  await db
    .update(shopeeAuthorizationStates)
    .set({ expiresAt: new Date(0) })
    .where(eq(shopeeAuthorizationStates.userId, userId));
  expect(await finishShopeeAuthorization(callback(value), config, never)).toBe('expired');
  expect(calls).toBe(0);
});

test('consome só a última intenção, cifra tokens e avança apenas após conexão real', async () => {
  const old = await state();
  const value = await state();
  expect(await finishShopeeAuthorization(callback(old), config, accepted)).toBe('expired');
  expect(await finishShopeeAuthorization(callback(value), config, accepted)).toBe('connected');
  expect(await finishShopeeAuthorization(callback(value), config, accepted)).toBe('expired');
  const [stored] = await db
    .select()
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, userId));
  expect(stored?.accessTokenEncrypted).not.toContain('test-access');
  expect(stored?.refreshTokenEncrypted).not.toContain('test-access');
  expect(stored?.applicationId).toBe('live:123');
  expect((await db.select().from(stores).where(eq(stores.userId, userId)))[0]?.phase).toBe(5);
  expect(await readShopeeAccess(userId, config, accepted)).toEqual({
    shopId: 987123456,
    accessToken: 'test-access',
    authorizationId: stored!.authorizationId,
  });
});

test('a superseded SLL attempt retains its return origin and cannot exchange its code', async () => {
  await db.insert(studentProducts).values({ userId: otherUser, product: 'sll' });
  await db.insert(manualProductGrants).values({ userId: otherUser, product: 'sll' });
  const old = authorizationUrl(
    await beginShopeeAuthorization(
      otherUser,
      sessionId(otherUser),
      config,
      'https://example.invalid',
      'sll',
    ),
  ).searchParams.get('state')!;
  await state(otherUser);
  expect(await getShopeeAuthorizationOrigin(otherUser, sessionId(otherUser), old)).toBe('sll');
  expect(await getShopeeAuthorizationOrigin(otherUser, 'wrong-session', old)).toBeNull();
  const fetcher = transport(() => {
    throw new Error('A superseded attempt cannot exchange its code.');
  });
  expect(await finishShopeeAuthorization(callback(old, otherUser), config, fetcher)).toBe(
    'expired',
  );
});

test('a mesma loja não pode gerar tokens para outra aluna', async () => {
  let calls = 0;
  expect(
    await finishShopeeAuthorization(
      callback(await state(otherUser), otherUser),
      config,
      transport(() => {
        calls++;
        return tokens();
      }),
    ),
  ).toBe('shop-used');
  expect(calls).toBe(0);
});

test('negação e conta principal consomem estado sem chamar API', async () => {
  for (const kind of ['denied', 'main-account'] as const) {
    const value = await state(otherUser);
    expect(
      await finishShopeeAuthorization(
        { userId: otherUser, sessionId: sessionId(otherUser), state: value, kind },
        config,
        accepted,
      ),
    ).toBe(kind);
    expect(await finishShopeeAuthorization(callback(value, otherUser), config, accepted)).toBe(
      'expired',
    );
  }
});

test('renovação concorrente troca uma vez e persiste o novo par', async () => {
  await db
    .update(shopeeConnections)
    .set({ accessTokenExpiresAt: new Date(0) })
    .where(eq(shopeeConnections.userId, userId));
  let calls = 0;
  const api = transport((init) => {
    calls++;
    expect(JSON.parse(String(init.body)).refresh_token).toBe('test-access-refresh');
    return tokens('rotated');
  });
  const values = await Promise.all([
    readShopeeAccess(userId, config, api),
    readShopeeAccess(userId, config, api),
  ]);
  expect(calls).toBe(1);
  expect(values.map((value) => value.accessToken)).toEqual(['rotated', 'rotated']);
});

test('leitura da conexão não renova o token e só vale para o mesmo aplicativo', async () => {
  await db
    .update(shopeeConnections)
    .set({ accessTokenExpiresAt: new Date(0) })
    .where(eq(shopeeConnections.userId, userId));
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = transport(() => {
    calls++;
    return new Response(null, { status: 429 });
  });
  try {
    expect(await getShopeeStatus(userId, config)).toMatchObject({
      connected: true,
      saved: true,
      shopId: 987123456,
    });
    expect(calls).toBe(0);
  } finally {
    globalThis.fetch = originalFetch;
  }
  const [stored] = await db
    .select()
    .from(shopeeConnections)
    .where(eq(shopeeConnections.userId, userId));
  expect(stored?.accessTokenExpiresAt.getTime()).toBe(0);
  expect(stored?.revokedAt).toBeNull();
  expect(await hasShopeeConnection(userId, { ...config, SHOPEE_ENVIRONMENT: 'sandbox' })).toBe(
    false,
  );
  expect(await hasShopeeConnection(randomUUID(), config)).toBe(false);
});

test('a passing refresh failure keeps the connection and retries later', async () => {
  const expire = (at: Date) =>
    db
      .update(shopeeConnections)
      .set({ accessTokenExpiresAt: at })
      .where(eq(shopeeConnections.userId, userId));
  await expire(new Date(0));
  const before = (
    await db.select().from(shopeeConnections).where(eq(shopeeConnections.userId, userId))
  )[0];
  let calls = 0;
  const offline = transport(() => {
    calls++;
    throw new Error('unknown outcome');
  });
  expect(await rejection(readShopeeAccess(userId, config, offline))).toMatchObject({
    reason: 'unavailable',
  });
  expect(
    await rejection(
      readShopeeAccess(
        userId,
        config,
        transport(() => {
          calls++;
          return new Response(null, { status: 503 });
        }),
      ),
    ),
  ).toMatchObject({ reason: 'unavailable' });
  expect(calls).toBe(2);
  const after = (
    await db.select().from(shopeeConnections).where(eq(shopeeConnections.userId, userId))
  )[0];
  expect(after?.revokedAt).toBeNull();
  expect(after?.refreshTokenEncrypted).toBe(before?.refreshTokenEncrypted);
  expect(await hasShopeeConnection(userId, config)).toBe(true);

  // Renovação adiantada que falha: o token atual ainda vale por 5 min e a operação segue.
  await expire(new Date(Date.now() + 5 * 60_000));
  expect((await readShopeeAccess(userId, config, offline)).accessToken).toBe('rotated');
});

test('a refresh the Shopee refuses asks for a new authorization and is not tried again', async () => {
  await db
    .update(shopeeConnections)
    .set({ accessTokenExpiresAt: new Date(0) })
    .where(eq(shopeeConnections.userId, userId));
  let calls = 0;
  const api = transport(() => {
    calls++;
    return Response.json({ error: 'error_param', message: 'invalid refresh_token' });
  });
  expect(await rejection(readShopeeAccess(userId, config, api))).toMatchObject({
    reason: 'rejected',
    authorization: true,
  });
  await rejection(readShopeeAccess(userId, config, api));
  expect(calls).toBe(1);
  expect(
    (await db.select().from(shopeeConnections).where(eq(shopeeConnections.userId, userId)))[0]
      ?.revokedAt,
  ).toBeInstanceOf(Date);
  expect(await hasShopeeConnection(userId, config)).toBe(false);
  expect(await getShopeeStatus(userId, config)).toMatchObject({ connected: false, saved: true });
});

test('sandbox não avança loja real e tokens não podem cruzar ambientes', async () => {
  const sandbox = {
    ...config,
    SHOPEE_ENVIRONMENT: 'sandbox' as const,
    SHOPEE_PILOT_USER_IDS: otherUser,
  };
  const input = { ...callback(await state(otherUser, sandbox), otherUser), shopId: 987123457 };
  expect(await finishShopeeAuthorization(input, sandbox, accepted)).toBe('sandbox');
  expect((await db.select().from(stores).where(eq(stores.userId, otherUser)))[0]?.phase).toBe(4);
  await rejection(readShopeeAccess(otherUser, config, accepted));
});

test('sandbox authorization and disconnect preserve the production link and pending state', async () => {
  const sandbox = {
    ...config,
    SHOPEE_ENVIRONMENT: 'sandbox' as const,
    SHOPEE_PILOT_USER_IDS: otherUser,
  };
  const liveState = await state(otherUser);
  const live = { ...callback(liveState, otherUser), shopId: 987123457 };
  expect(await finishShopeeAuthorization(live, config, accepted)).toBe('connected');
  const liveAccess = await readShopeeAccess(otherUser, config, accepted);
  const pendingLive = await state(otherUser);
  const testShop = { ...callback(await state(otherUser, sandbox), otherUser), shopId: 987123457 };
  expect(
    await finishShopeeAuthorization(
      testShop,
      sandbox,
      transport(() => tokens('sandbox')),
    ),
  ).toBe('sandbox');
  expect(await readShopeeAccess(otherUser, config, accepted)).toEqual(liveAccess);
  expect((await readShopeeAccess(otherUser, sandbox, accepted)).accessToken).toBe('sandbox');
  await removeShopeeConnection(otherUser, sandbox);
  expect(await getShopeeStatus(otherUser, sandbox)).toEqual({ connected: false, saved: false });
  expect(await readShopeeAccess(otherUser, config, accepted)).toEqual(liveAccess);
  expect(await finishShopeeAuthorization(callback(pendingLive, otherUser), config, accepted)).toBe(
    'shop-used',
  );
});

test('an in-flight write finishes before disconnect and stale authorization cannot write again', async () => {
  const access = await readShopeeAccess(otherUser, config, accepted);
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();
  let calls = 0;
  const fetcher = guardShopeeWrites(
    otherUser,
    config,
    access,
    transport(() => {
      calls++;
      started.resolve();
      return response.promise;
    }),
  );
  const send = () =>
    fetcher('https://partner.shopeemobile.com/api/v2/product/update_item', { method: 'POST' });
  const first = send();
  await started.promise;
  const removing = removeShopeeConnection(otherUser, config);
  try {
    expect(await hasShopeeConnection(otherUser, config)).toBe(true);
  } finally {
    response.resolve(Response.json({ error: '' }));
    await Promise.all([first, removing]);
  }
  await rejection(send());
  const next = { ...callback(await state(otherUser), otherUser), shopId: access.shopId };
  expect(await finishShopeeAuthorization(next, config, accepted)).toBe('connected');
  await rejection(send());
  expect(calls).toBe(1);
});

test('disconnect invalidates the current app authorization and keeps the return origin', async () => {
  const pending = await state();
  await removeShopeeConnection(userId, config);
  expect(await getShopeeAuthorizationOrigin(userId, sessionId(userId), pending)).toBe(
    'loja-pronta',
  );
  expect(await finishShopeeAuthorization(callback(pending), config, accepted)).toBe('expired');
  expect(
    await db.select().from(shopeeConnections).where(eq(shopeeConnections.userId, userId)),
  ).toHaveLength(0);
  expect(
    await db.select().from(shopeeConnections).where(eq(shopeeConnections.userId, otherUser)),
  ).toHaveLength(1);
});

test('retorno colado mantém sessão e uso único antes de persistir a conexão', async () => {
  await addSession(userId, 'manual-session');
  const manual = {
    ...config,
    SHOPEE_CALLBACK_MODE: 'manual' as const,
    SHOPEE_REDIRECT_URI: 'https://legacy.example.invalid/favicon.ico',
  };
  const link = authorizationUrl(
    await beginShopeeAuthorization(userId, 'manual-session', manual, 'https://new.example.invalid'),
  );
  const returned = new URL(link.searchParams.get('redirect_uri')!);
  returned.search = new URLSearchParams({
    state: link.searchParams.get('state')!,
    code: 'manual-code',
    shop_id: '987123459',
  }).toString();
  const parsed = parseManualShopeeCallback(returned.toString(), manual)!;
  let calls = 0;
  const api = transport(() => {
    calls++;
    return tokens('manual-access');
  });
  expect(
    await finishShopeeAuthorization({ ...parsed, userId, sessionId: 'wrong-session' }, manual, api),
  ).toBe('expired');
  expect(calls).toBe(0);
  expect(
    await finishShopeeAuthorization(
      { ...parsed, userId, sessionId: 'manual-session' },
      manual,
      api,
    ),
  ).toBe('connected');
  expect(
    await finishShopeeAuthorization(
      { ...parsed, userId, sessionId: 'manual-session' },
      manual,
      api,
    ),
  ).toBe('expired');
  expect(calls).toBe(1);
  expect(await readShopeeAccess(userId, manual, api)).toMatchObject({
    shopId: 987123459,
    accessToken: 'manual-access',
  });
  await removeShopeeConnection(userId, manual);
});

test('recovered products can connect before setup without advancing the setup phase', async () => {
  const id = randomUUID();
  await addAccount(id);
  try {
    await db.insert(stores).values({ userId: id, phase: 1 });
    await db.insert(studentProducts).values({ userId: id, product: 'loja-pronta' });
    await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta' });
    const url = authorizationUrl(
      await beginShopeeAuthorization(
        id,
        sessionId(id),
        config,
        'https://example.invalid',
        'recovered',
      ),
    );
    expect(
      await finishShopeeAuthorization(
        { ...callback(url.searchParams.get('state')!, id), shopId: 987123460 },
        config,
        accepted,
      ),
    ).toBe('connected');
    expect((await db.select().from(stores).where(eq(stores.userId, id)))[0]?.phase).toBe(1);
    const next = authorizationUrl(
      await beginShopeeAuthorization(
        id,
        sessionId(id),
        config,
        'https://example.invalid',
        'recovered',
      ),
    );
    await db.delete(studentProducts).where(eq(studentProducts.userId, id));
    let calls = 0;
    expect(
      await finishShopeeAuthorization(
        { ...callback(next.searchParams.get('state')!, id), shopId: 987123460 },
        config,
        transport(() => {
          calls++;
          return tokens();
        }),
      ),
    ).toBe('expired');
    expect(calls).toBe(0);
  } finally {
    await db.delete(user).where(eq(user.id, id));
  }
});

/** Uma aluna própria por teste, já conectada, para não depender da ordem dos outros testes. */
async function connectedStudent(shopId: number) {
  const id = randomUUID();
  // Conta com sessão: a autorização confere de novo a conta e a sessão antes de gravar.
  await addAccount(id);
  await db.insert(stores).values({ userId: id, phase: 4 });
  await db.insert(studentProducts).values({ userId: id, product: 'loja-pronta' });
  await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta' });
  expect(
    await finishShopeeAuthorization({ ...callback(await state(id), id), shopId }, config, accepted),
  ).toBe('connected');
  return id;
}

const shopInfo = z.object({ shop_name: z.string() });

test('waiting for a busy Shopee lock gives up on time and does not hold pool connections', async () => {
  const id = await connectedStudent(987123470);
  try {
    const access = await readShopeeAccess(id, config, accepted);
    const started = Promise.withResolvers<void>();
    const response = Promise.withResolvers<Response>();
    const write = guardShopeeWrites(
      id,
      config,
      access,
      transport(() => {
        started.resolve();
        return response.promise;
      }),
    )('https://partner.shopeemobile.com/api/v2/product/update_item', { method: 'POST' });
    await started.promise;
    try {
      // Mais esperas que conexões no pool (10): antes, cada uma segurava uma conexão parada.
      const waiting = Array.from({ length: 15 }, () =>
        rejection(readShopeeAccess(id, config, accepted, { lockWaitMs: 1500 })),
      );
      const began = Date.now();
      await db.select({ id: user.id }).from(user).where(eq(user.id, id));
      expect(Date.now() - began).toBeLessThan(1000);
      for (const error of await Promise.all(waiting))
        expect(error).toMatchObject({ reason: 'unavailable' });
    } finally {
      response.resolve(Response.json({ error: '' }));
      await write;
    }
    expect((await readShopeeAccess(id, config, accepted)).shopId).toBe(987123470);
  } finally {
    await db.delete(user).where(eq(user.id, id));
  }
});

test('a token the Shopee rejects asks for a new authorization, but only while it is current', async () => {
  const id = await connectedStudent(987123471);
  try {
    const rejected = transport(() => Response.json({ error: 'error_auth' }, { status: 403 }));
    const stale = await readShopeeAccess(id, config, accepted);
    await db
      .update(shopeeConnections)
      .set({ accessTokenExpiresAt: new Date(0) })
      .where(eq(shopeeConnections.userId, id));
    const current = await readShopeeAccess(
      id,
      config,
      transport(() => tokens('renewed')),
    );
    expect(current.accessToken).toBe('renewed');

    // O token antigo foi trocado por uma renovação: a recusa dele não derruba a conexão nova.
    await rejection(
      readShopeeResource(config, stale, '/api/v2/shop/get_shop_info', shopInfo, {}, rejected),
    );
    expect(await hasShopeeConnection(id, config)).toBe(true);

    // Um erro de negócio também não derruba.
    await rejection(
      readShopeeResource(
        config,
        current,
        '/api/v2/shop/get_shop_info',
        shopInfo,
        {},
        transport(() => Response.json({ error: 'error_param' })),
      ),
    );
    expect(await hasShopeeConnection(id, config)).toBe(true);

    const error = await rejection(
      readShopeeResource(config, current, '/api/v2/shop/get_shop_info', shopInfo, {}, rejected),
    );
    expect(error).toMatchObject({ reason: 'rejected', authorization: true });
    expect(await hasShopeeConnection(id, config)).toBe(false);
    expect(await getShopeeStatus(id, config)).toMatchObject({ connected: false, saved: true });
  } finally {
    await db.delete(user).where(eq(user.id, id));
  }
});

const setExpiry = (id: string, at: Date, revokedAt: Date | null = null) =>
  db
    .update(shopeeConnections)
    .set({ refreshTokenExpiresAt: at, revokedAt })
    .where(eq(shopeeConnections.userId, id));
const readConnectionRow = async (id: string) =>
  (await db.select().from(shopeeConnections).where(eq(shopeeConnections.userId, id)))[0]!;

test('the scheduled renewal refreshes only active connections close to the 30-day limit', async () => {
  const due = await connectedStudent(987123472);
  const fresh = await connectedStudent(987123473);
  const revoked = await connectedStudent(987123474);
  const day = 24 * 60 * 60_000;
  try {
    // A autorização já grava a validade de 30 dias.
    expect((await readConnectionRow(fresh)).refreshTokenExpiresAt.getTime()).toBeGreaterThan(
      Date.now() + 29 * day,
    );
    await setExpiry(due, new Date(Date.now() + 2 * day));
    await setExpiry(fresh, new Date(Date.now() + 20 * day));
    await setExpiry(revoked, new Date(Date.now() + day), new Date());

    let calls = 0;
    const offline = transport(() => {
      calls++;
      return new Response(null, { status: 503 });
    });
    // Shopee fora do ar: nada é revogado e a conexão segue na fila.
    expect(await renewExpiringShopeeConnections(config, offline)).toBe(1);
    expect(calls).toBe(1);
    expect((await readConnectionRow(due)).revokedAt).toBeNull();
    expect((await readConnectionRow(due)).refreshTokenExpiresAt.getTime()).toBeLessThan(
      Date.now() + 3 * day,
    );

    const api = transport(() => {
      calls++;
      return tokens('renewed');
    });
    expect(await renewExpiringShopeeConnections(config, api)).toBe(1);
    expect(calls).toBe(2);
    const renewed = await readConnectionRow(due);
    expect(renewed.refreshTokenExpiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * day);
    expect((await readShopeeAccess(due, config, accepted)).accessToken).toBe('renewed');

    // Na rodada seguinte ninguém está perto de vencer.
    expect(await renewExpiringShopeeConnections(config, api)).toBe(0);
    expect(calls).toBe(2);
    expect((await readConnectionRow(fresh)).refreshTokenExpiresAt.getTime()).toBeLessThan(
      Date.now() + 21 * day,
    );
  } finally {
    for (const id of [due, fresh, revoked]) await db.delete(user).where(eq(user.id, id));
  }
});

test.each([
  'deleted session',
  'expired session',
  'staff visit',
  'temporary password',
  'banned account',
  'revoked access',
  'removed pilot role',
  'reset store phase',
])('Shopee authorization checks %s before exchanging and before saving', async (scenario) => {
  for (const timing of ['before exchange', 'during exchange']) {
    const id = randomUUID();
    const sid = sessionId(id);
    await addAccount(id);
    try {
      await db.insert(stores).values({ userId: id, phase: 4 });
      await db.insert(studentProducts).values({ userId: id, product: 'loja-pronta' });
      await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta' });
      const pilot =
        scenario === 'removed pilot role'
          ? { ...config, SHOPEE_PILOT_USER_IDS: otherUser }
          : config;
      if (scenario === 'removed pilot role') {
        await db.update(user).set({ role: 'admin' }).where(eq(user.id, id));
      }

      const pending = { ...callback(await state(id, pilot), id), shopId: 987123461 };
      const change = async () => {
        switch (scenario) {
          case 'deleted session':
            await db.delete(session).where(eq(session.id, sid));
            break;
          case 'expired session':
            await db
              .update(session)
              .set({ expiresAt: new Date(0) })
              .where(eq(session.id, sid));
            break;
          case 'staff visit':
            await db.update(session).set({ impersonatedBy: otherUser }).where(eq(session.id, sid));
            break;
          case 'temporary password':
            await db.update(user).set({ mustChangePassword: null }).where(eq(user.id, id));
            break;
          case 'banned account':
            await db.update(user).set({ banned: true }).where(eq(user.id, id));
            break;
          case 'revoked access':
            await db.delete(manualProductGrants).where(eq(manualProductGrants.userId, id));
            break;
          case 'removed pilot role':
            await db.update(user).set({ role: 'user' }).where(eq(user.id, id));
            break;
          case 'reset store phase':
            await db.update(stores).set({ phase: 3 }).where(eq(stores.userId, id));
            break;
        }
      };
      if (timing === 'before exchange') {
        await change();
      }

      let calls = 0;
      const api = transport(async () => {
        calls++;
        await change();
        return tokens();
      });
      expect(await finishShopeeAuthorization(pending, pilot, api)).toBe('expired');
      expect(calls).toBe(timing === 'before exchange' ? 0 : 1);
      const [intent] = await db
        .select({ consumedAt: shopeeAuthorizationStates.consumedAt })
        .from(shopeeAuthorizationStates)
        .where(
          and(
            eq(shopeeAuthorizationStates.userId, id),
            eq(shopeeAuthorizationStates.sessionId, sid),
          ),
        );
      if (timing === 'before exchange') {
        expect(intent?.consumedAt).toBeNull();
      } else {
        expect(intent?.consumedAt).toBeInstanceOf(Date);
      }

      expect(
        await db.select().from(shopeeConnections).where(eq(shopeeConnections.userId, id)),
      ).toEqual([]);
      expect(await db.select().from(assistantJobs).where(eq(assistantJobs.userId, id))).toEqual([]);
      expect((await db.select().from(stores).where(eq(stores.userId, id)))[0]?.phase).toBe(
        scenario === 'reset store phase' ? 3 : 4,
      );
    } finally {
      await db.delete(user).where(eq(user.id, id));
    }
  }
});
