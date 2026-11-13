import { afterAll, expect, test } from 'bun:test';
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
  try {
    await blocker.query('begin');
    await blocker.query('lock table runtime_heartbeats in access exclusive mode');

    const unavailable = await GET();
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toEqual({ ok: false });
  } finally {
    await blocker.query('rollback');
    blocker.release();
  }

  await writeAssistantHeartbeat(assistantId);
  expect((await GET()).status).toBe(200);
});
