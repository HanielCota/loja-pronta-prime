import { afterAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { discardAbandonedCollections } from '@/features/assistant/server/collection-maintenance';
import { db } from '@/server/db';
import {
  assistantJobs,
  shopeeCollectionRuns,
  shopeeMetricSnapshots,
  user,
} from '@/server/db/schema';

const student = randomUUID();
const historicalStudent = randomUUID();
const ids = [student, historicalStudent];

afterAll(async () => {
  await db.delete(user).where(inArray(user.id, ids));
  await db.$client.end();
});

test('cleanup removes only unpublished snapshots whose owning attempt is gone', async () => {
  await db
    .insert(user)
    .values(ids.map((id) => ({ id, name: 'Collection fixture', email: `${id}@example.invalid` })));
  const activeJob = randomUUID();
  const expiredJob = randomUUID();
  const deletedJob = randomUUID();
  await db.insert(assistantJobs).values(
    [activeJob, expiredJob, deletedJob].map((id) => ({
      id,
      userId: student,
      kind: 'collect' as const,
      deduplicationKey: `collection-maintenance:${id}`,
      status: 'running' as const,
      attempts: 2,
      leaseUntil:
        id === expiredJob ? new Date(0) : sql`statement_timestamp() + interval '5 minutes'`,
    })),
  );

  const runs = {
    current: randomUUID(),
    previous: randomUUID(),
    expired: randomUUID(),
    deleted: randomUUID(),
    completed: randomUUID(),
    legacy: randomUUID(),
    recent: randomUUID(),
    rollingDeploy: randomUUID(),
  };
  const run = { userId: student, shopId: 123, applicationId: 'live:123' };
  const older = sql`statement_timestamp() - interval '2 days'`;
  await db.insert(shopeeCollectionRuns).values([
    { ...run, id: runs.current, jobId: activeJob, jobAttempt: 2, startedAt: older },
    { ...run, id: runs.previous, jobId: activeJob, jobAttempt: 1 },
    { ...run, id: runs.expired, jobId: expiredJob, jobAttempt: 2 },
    { ...run, id: runs.deleted, jobId: deletedJob, jobAttempt: 2 },
    { ...run, id: runs.completed, jobId: expiredJob, jobAttempt: 1, status: 'completed' },
    { ...run, userId: historicalStudent, id: runs.legacy, startedAt: older },
    { ...run, userId: historicalStudent, id: runs.recent },
    { ...run, id: runs.rollingDeploy, startedAt: older },
  ]);
  await db
    .insert(shopeeMetricSnapshots)
    .values(Object.values(runs).map((runId) => ({ runId, itemId: 1, title: 'Listing' })));
  await db.delete(assistantJobs).where(eq(assistantJobs.id, deletedJob));

  const blocker = await db.$client.connect();
  try {
    await blocker.query('begin');
    await blocker.query('select id from assistant_jobs where id = $1 for update', [expiredJob]);
    expect(await discardAbandonedCollections()).toBe(3);
  } finally {
    await blocker.query('rollback');
    blocker.release();
  }

  expect(await discardAbandonedCollections()).toBe(1);
  expect(await discardAbandonedCollections()).toBe(0);
  const all = await db
    .select()
    .from(shopeeCollectionRuns)
    .where(inArray(shopeeCollectionRuns.id, Object.values(runs)));
  const abandoned = [runs.previous, runs.expired, runs.deleted, runs.legacy];
  for (const id of abandoned) {
    expect(all.find((row) => row.id === id)).toMatchObject({
      status: 'failed',
      failure: 'interrupted',
    });
  }

  expect(all.find((row) => row.id === runs.completed)?.status).toBe('completed');
  const snapshots = await db
    .select({ id: shopeeMetricSnapshots.runId })
    .from(shopeeMetricSnapshots)
    .where(inArray(shopeeMetricSnapshots.runId, Object.values(runs)));
  expect(snapshots.map(({ id }) => id).toSorted()).toEqual(
    [runs.current, runs.completed, runs.recent, runs.rollingDeploy].toSorted(),
  );
});
