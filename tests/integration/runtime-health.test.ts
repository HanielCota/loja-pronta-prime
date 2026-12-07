import { afterAll, expect, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { GET } from '@/app/api/health/route';
import { db } from '@/server/db';
import { runtimeHeartbeats } from '@/server/db/schema';
import {
  hasHealthyAssistantWorker,
  pruneStaleAssistantHeartbeats,
  removeAssistantHeartbeat,
  writeAssistantHeartbeat,
} from '@/server/runtime-health';

const assistantId = randomUUID();
const futureId = randomUUID();
const staleId = randomUUID();
const otherId = randomUUID();
const ids = [assistantId, futureId, staleId, otherId];

afterAll(async () => {
  await db.delete(runtimeHeartbeats).where(inArray(runtimeHeartbeats.id, ids));
  await db.$client.end();
});

test('readiness ignores stale, future and unrelated heartbeats and recovers on a current write', async () => {
  await db.insert(runtimeHeartbeats).values([
    { id: futureId, service: 'assistant', seenAt: sql`statement_timestamp() + interval '1 day'` },
    { id: staleId, service: 'assistant', seenAt: sql`statement_timestamp() - interval '1 day'` },
    { id: otherId, service: 'another-worker' },
  ]);

  const unavailable = await GET();
  expect(unavailable.status).toBe(503);
  expect(await unavailable.json()).toEqual({ ok: false });

  await writeAssistantHeartbeat(futureId);
  expect(await hasHealthyAssistantWorker()).toBe(true);
  await removeAssistantHeartbeat(futureId);
  await writeAssistantHeartbeat(assistantId);

  const available = await GET();
  expect(available.status).toBe(200);
  expect(available.headers.get('cache-control')).toBe('no-store');
  expect(await available.json()).toEqual({ ok: true });

  await pruneStaleAssistantHeartbeats();
  expect(
    (await db.select().from(runtimeHeartbeats).where(inArray(runtimeHeartbeats.id, ids)))
      .map((row) => row.id)
      .toSorted(),
  ).toEqual([assistantId, otherId].toSorted());
  await removeAssistantHeartbeat(assistantId);
  expect(await hasHealthyAssistantWorker()).toBe(false);
  expect(
    await db.query.runtimeHeartbeats.findFirst({ where: eq(runtimeHeartbeats.id, otherId) }),
  ).toBeDefined();
});

test('readiness fails closed when PostgreSQL cannot read the heartbeat table in time', async () => {
  const blocker = await db.$client.connect();
  const report = spyOn(console, 'error').mockImplementation(() => {});
  try {
    await blocker.query('begin');
    await blocker.query('lock table runtime_heartbeats in access exclusive mode');

    const unavailable = await GET();
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toEqual({ ok: false });
    expect(report.mock.calls).toContainEqual([
      '[health] Database readiness probe failed.',
      { errorKind: 'error', sqlState: '57014' },
    ]);
    const { rows } = await db.$client.query(
      `select pid from pg_stat_activity
       where datname = current_database() and pid <> pg_backend_pid() and state = 'active'
         and query like 'select exists (%from runtime_heartbeats%'`,
    );
    expect(rows).toEqual([]);
  } finally {
    report.mockRestore();
    await blocker.query('rollback');
    blocker.release();
  }

  await writeAssistantHeartbeat(assistantId);
  expect((await GET()).status).toBe(200);
});

test('heartbeat maintenance skips locked rows and deletes at most one stale batch', async () => {
  const prefix = `heartbeat-cleanup-${randomUUID()}-`;
  const blocker = await db.$client.connect();
  try {
    await db.$client.query(
      `insert into runtime_heartbeats (id, service, seen_at)
       select $1 || i, 'assistant', statement_timestamp() - interval '3 hours' + i * interval '1 second'
       from generate_series(0, 5001) i`,
      [prefix],
    );
    await blocker.query('begin');
    await blocker.query('select id from runtime_heartbeats where id = $1 for update', [
      `${prefix}0`,
    ]);
    await pruneStaleAssistantHeartbeats();
    const { rows } = await db.$client.query(
      'select id from runtime_heartbeats where id like $1 order by id',
      [`${prefix}%`],
    );
    expect(rows).toEqual([{ id: `${prefix}0` }, { id: `${prefix}5001` }]);
    await blocker.query('rollback');
    await Promise.all([pruneStaleAssistantHeartbeats(), pruneStaleAssistantHeartbeats()]);
    expect(
      (await db.$client.query('select id from runtime_heartbeats where id like $1', [`${prefix}%`]))
        .rows,
    ).toEqual([]);
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await db.$client.query('delete from runtime_heartbeats where id like $1', [`${prefix}%`]);
  }
}, 15_000);
