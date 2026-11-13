import { afterAll, beforeAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { pruneExpiredAuthRows } from '@/features/auth/server/maintenance';
import { session, user } from '@/server/db/schema/auth';
import { blingAuthorizationStates, blingConnections } from '@/server/db/schema/bling';
import {
  beginBlingAuthorization,
  finishBlingAuthorization,
  getBlingStatus,
  readBlingPreview,
  removeBlingConnection,
} from '@/features/bling/server/connection';
import type { BlingConfiguration } from '@/features/bling/model';
import { rejection, rejectionMessage } from '../support/rejection';

const userId = randomUUID();
const actor = { userId, sessionId: randomUUID() };
const config: BlingConfiguration = {
  BLING_ENABLED: 'true',
  BLING_CLIENT_ID: 'test-client',
  BLING_CLIENT_SECRET: 'test-secret',
  BLING_EXPECTED_CNPJ: '00000000000000',
  BLING_TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32),
};
const previous = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
beforeAll(async () => {
  Object.assign(process.env, config);
  await db.insert(user).values({
    id: userId,
    name: 'Bling pilot',
    email: `${userId}@example.invalid`,
    role: 'admin',
    mustChangePassword: false,
  });
  await db.insert(session).values({
    id: actor.sessionId,
    userId,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + 60 * 60_000),
  });
});
afterAll(async () => {
  await db.delete(user).where(eq(user.id, userId));
  for (const key of Object.keys(config)) {
    const value = previous[key];
    if (value === undefined) {
      delete process.env[key];
      continue;
    }
    process.env[key] = value;
  }
  await db.$client.end();
});

const transport = (handler: (url: URL, init: RequestInit) => Response | Promise<Response>) =>
  ((url: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(handler(new URL(String(url)), init ?? {}))) as typeof fetch;
const tokens = (access = 'test-access') =>
  Response.json({
    access_token: access,
    refresh_token: `${access}-refresh`,
    token_type: 'Bearer',
    expires_in: 3600,
  });

async function state() {
  return new URL(await beginBlingAuthorization(actor, config)).searchParams.get('state')!;
}
const callback = (value: string) => ({
  ...actor,
  state: value,
  denied: false,
  code: 'test-code',
});
const accepted = transport((url) =>
  url.pathname.endsWith('/oauth/token')
    ? tokens()
    : Response.json({
        data: { id: 'company-test', nome: 'Empresa de teste', cnpj: config.BLING_EXPECTED_CNPJ },
      }),
);

test('the callback checks owner, session, expiry and single use before calling Bling', async () => {
  const value = await state();
  let calls = 0;
  const never = transport(() => {
    calls++;
    throw new Error('Unexpected provider call.');
  });
  expect(
    await finishBlingAuthorization({ ...callback(value), userId: 'wrong-user' }, config, never),
  ).toBe('expired');
  expect(
    await finishBlingAuthorization(
      { ...callback(value), sessionId: 'wrong-session' },
      config,
      never,
    ),
  ).toBe('expired');
  expect(calls).toBe(0);
  expect(await finishBlingAuthorization(callback(value), config, accepted)).toBe('connected');
  expect(await finishBlingAuthorization(callback(value), config, never)).toBe('expired');
  const [stored] = await db.select().from(blingConnections).where(eq(blingConnections.id, 'main'));
  expect(stored?.accessTokenEncrypted).not.toContain('test-access');
  expect(stored?.refreshTokenEncrypted).not.toContain('test-access');
  const expired = await state();
  await db
    .update(blingAuthorizationStates)
    .set({ expiresAt: new Date(0) })
    .where(eq(blingAuthorizationStates.userId, userId));
  expect(await finishBlingAuthorization(callback(expired), config, never)).toBe('expired');
}, 15000);

test('a wrong company, denial and transport failure preserve a valid connection', async () => {
  const value = await state();
  const wrong = transport((url) =>
    url.pathname.endsWith('/oauth/token')
      ? tokens('wrong')
      : Response.json({ data: { id: 'other', nome: 'Outra empresa', cnpj: '11111111111111' } }),
  );
  expect(await finishBlingAuthorization(callback(value), config, wrong)).toBe('company');
  expect(
    await finishBlingAuthorization({ ...callback(await state()), denied: true }, config, wrong),
  ).toBe('denied');
  expect(
    await finishBlingAuthorization(
      callback(await state()),
      config,
      transport(() => {
        throw new Error('network');
      }),
    ),
  ).toBe('failed');
  const [connection] = await db
    .select()
    .from(blingConnections)
    .where(eq(blingConnections.id, 'main'));
  expect(connection?.companyId).toBe('company-test');
  expect(connection?.companyCnpj).toBe(config.BLING_EXPECTED_CNPJ);
}, 15000);

test('expired Bling returns bypass the pilot lock and cleanup preserves live or locked states', async () => {
  const expired = await state();
  await db.update(blingAuthorizationStates).set({ expiresAt: new Date(0) });
  const blocker = await db.$client.connect();
  const never = transport(() => {
    throw new Error('Unexpected provider call.');
  });
  let pending: ReturnType<typeof finishBlingAuthorization> | undefined;
  try {
    await blocker.query('begin');
    await blocker.query("select pg_advisory_xact_lock(hashtext('bling:main'))");
    await blocker.query('select state_hash from bling_authorization_states for update');
    pending = finishBlingAuthorization(callback(expired), config, never);
    expect(await Promise.race([pending, Bun.sleep(1500).then(() => 'waiting')])).toBe('expired');
    await pruneExpiredAuthRows();
    expect(await db.select().from(blingAuthorizationStates)).toHaveLength(1);

    await blocker.query('rollback');
    await Promise.all([pruneExpiredAuthRows(), pruneExpiredAuthRows()]);
    expect(await db.select().from(blingAuthorizationStates)).toHaveLength(0);

    const active = await state();
    await pruneExpiredAuthRows();
    expect(
      await finishBlingAuthorization({ ...callback(active), denied: true }, config, never),
    ).toBe('denied');
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await pending?.catch(() => {});
  }
}, 15_000);

test('a Bling state that expires while the callback waits for its row is never exchanged', async () => {
  const active = await state();
  const blocker = await db.$client.connect();
  let pending: ReturnType<typeof finishBlingAuthorization> | undefined;
  let providerCalls = 0;
  try {
    await blocker.query('begin');
    await blocker.query('update bling_authorization_states set expires_at = clock_timestamp()');
    pending = finishBlingAuthorization(
      callback(active),
      config,
      transport(() => {
        providerCalls++;
        return tokens();
      }),
    );
    void pending.catch(() => {});
    const deadline = Date.now() + 4000;
    let waiting = false;
    while (Date.now() < deadline) {
      const { rowCount } = await db.$client.query(
        "select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query like '%from \"bling_authorization_states\"%for update%'",
      );
      if (rowCount) {
        waiting = true;
        break;
      }

      await Bun.sleep(20);
    }

    expect(waiting).toBe(true);
    await blocker.query('commit');
    expect(await pending).toBe('expired');
    expect(providerCalls).toBe(0);
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await pending?.catch(() => {});
  }
}, 15_000);

test('concurrent previews rotate once and persist both new tokens', async () => {
  await db
    .update(blingConnections)
    .set({ expiresAt: new Date(0) })
    .where(eq(blingConnections.id, 'main'));
  let renewals = 0;
  const api = transport((url, init) => {
    if (url.pathname.endsWith('/oauth/token')) {
      renewals++;
      expect(new URLSearchParams(String(init.body)).get('refresh_token')).toBe(
        'test-access-refresh',
      );
      return tokens('rotated');
    }
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer rotated');
    return Response.json({ data: [] });
  });
  const previews = await Promise.all([readBlingPreview(actor, api), readBlingPreview(actor, api)]);
  expect(renewals).toBe(1);
  expect(previews).toHaveLength(2);
}, 15000);

test.each(['disconnect', 'reauthorize'] as const)(
  'a refresh commits its claim before calling Bling and cannot overwrite %s',
  async (operation) => {
    const value = await state();
    expect(await finishBlingAuthorization(callback(value), config, accepted)).toBe('connected');
    await db.update(blingConnections).set({ expiresAt: new Date(0) });
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<Response>();
    let reads = 0;
    const pending = readBlingPreview(
      actor,
      transport((url) => {
        if (url.pathname.endsWith('/oauth/token')) {
          started.resolve();
          return release.promise;
        }

        reads++;
        return Response.json({ data: [] });
      }),
    );
    void pending.catch(() => {});
    try {
      await Promise.race([started.promise, pending]);
      const [claimed] = await db.select().from(blingConnections);
      expect(claimed?.refreshAttempt).toBeString();
      expect(claimed?.revokedAt).toBeInstanceOf(Date);
      expect((await getBlingStatus()).status).toBe('connected');

      if (operation === 'disconnect') {
        await removeBlingConnection(actor);
      } else {
        expect(await finishBlingAuthorization(callback(await state()), config, accepted)).toBe(
          'connected',
        );
      }

      release.resolve(tokens('late'));
      expect(await rejectionMessage(pending)).toContain('novamente');
      expect(reads).toBe(0);
      const [current] = await db.select().from(blingConnections);
      if (operation === 'disconnect') {
        expect(current).toBeUndefined();
      } else {
        expect(current?.refreshAttempt).toBeNull();
        expect(current?.revokedAt).toBeNull();
        expect(current?.accessTokenEncrypted).not.toBe(claimed?.accessTokenEncrypted);
      }
    } finally {
      release.resolve(tokens());
      await pending.catch(() => {});
    }
  },
  15_000,
);

test('an abandoned refresh blocks the old token and requires fresh authorization', async () => {
  expect(await finishBlingAuthorization(callback(await state()), config, accepted)).toBe(
    'connected',
  );
  await db.update(blingConnections).set({
    expiresAt: new Date(0),
    revokedAt: new Date(0),
    refreshAttempt: randomUUID(),
  });
  let calls = 0;
  expect((await getBlingStatus()).status).toBe('disconnected');
  expect(
    await rejectionMessage(
      readBlingPreview(
        actor,
        transport(() => {
          calls++;
          return tokens();
        }),
      ),
    ),
  ).toContain('novamente');
  expect(calls).toBe(0);
  expect(await finishBlingAuthorization(callback(await state()), config, accepted)).toBe(
    'connected',
  );
});

test('uncertain rotation requires reauthorization and disconnect removes the tokens', async () => {
  await db
    .update(blingConnections)
    .set({ expiresAt: new Date(0) })
    .where(eq(blingConnections.id, 'main'));
  expect(
    await rejectionMessage(
      readBlingPreview(
        actor,
        transport(() => {
          throw new Error('unknown remote outcome');
        }),
      ),
    ),
  ).toContain('novamente');
  const [connection] = await db
    .select()
    .from(blingConnections)
    .where(eq(blingConnections.id, 'main'));
  expect(connection?.revokedAt).toBeInstanceOf(Date);
  await removeBlingConnection(actor);
  expect(await db.select().from(blingConnections)).toHaveLength(0);
  expect(await db.select().from(blingAuthorizationStates)).toHaveLength(0);
});

test('the callback consumes its code before I/O and refuses to save after access is removed', async () => {
  const value = await state();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<Response>();
  const pending = finishBlingAuthorization(
    callback(value),
    config,
    transport((url) => {
      if (url.pathname.endsWith('/oauth/token')) {
        started.resolve();
        return release.promise;
      }

      return accepted(url);
    }),
  );
  try {
    expect(await Promise.race([started.promise.then(() => 'started'), pending])).toBe('started');
    const [claim] = await db.select().from(blingAuthorizationStates);
    expect(claim?.consumedAt).toBeInstanceOf(Date);
    expect(await finishBlingAuthorization(callback(value), config, accepted)).toBe('expired');
    await db.update(user).set({ role: 'user' }).where(eq(user.id, userId));
    release.resolve(tokens());
    expect(await pending).toBe('expired');
    expect(await db.select().from(blingConnections)).toHaveLength(0);
  } finally {
    release.resolve(tokens());
    await pending;
    await db.update(user).set({ role: 'admin' }).where(eq(user.id, userId));
  }
});

test('disconnect finishes while a callback is waiting for Bling and prevents its save', async () => {
  const value = await state();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<Response>();
  const pending = finishBlingAuthorization(
    callback(value),
    config,
    transport((url) => {
      if (url.pathname.endsWith('/oauth/token')) {
        started.resolve();
        return release.promise;
      }

      return accepted(url);
    }),
  );
  try {
    expect(await Promise.race([started.promise.then(() => 'started'), pending])).toBe('started');
    await removeBlingConnection(actor);
    release.resolve(tokens());
    expect(await pending).toBe('expired');
    expect(await db.select().from(blingConnections)).toHaveLength(0);
  } finally {
    release.resolve(tokens());
    await pending;
  }
});

test('a preview discarded after session expiry leaves the shared connection active', async () => {
  expect(await finishBlingAuthorization(callback(await state()), config, accepted)).toBe(
    'connected',
  );
  const lookup = transport(async (url) => {
    if (url.pathname.endsWith('/produtos')) {
      await db
        .update(session)
        .set({ expiresAt: new Date(0) })
        .where(eq(session.id, actor.sessionId));
    }

    return Response.json({ data: [] });
  });
  try {
    expect(await rejection(readBlingPreview(actor, lookup))).toMatchObject({
      reason: 'authorization',
    });
    const [connection] = await db.select().from(blingConnections);
    expect(connection?.revokedAt).toBeNull();
  } finally {
    await db
      .update(session)
      .set({ expiresAt: new Date(Date.now() + 60 * 60_000) })
      .where(eq(session.id, actor.sessionId));
    await removeBlingConnection(actor);
  }
});
