import { expect, mock, spyOn, test } from 'bun:test';
import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';

const endPool = mock(async () => {});
const processRecoveredPublication = mock(async () => false);
const processStoreChange = mock(async () => false);
const claimAssistantJob = mock(
  async (): Promise<{ id: string; kind: string } | undefined> => undefined,
);
const processAssistantJob = mock(async () => 'done');
const writeAssistantHeartbeat = mock(async () => {});
const removeAssistantHeartbeat = mock(async () => {});
const pruneExpiredAuthRows = mock(async () => {});

mock.module('@/server/db', () => ({ db: { $client: { end: endPool } } }));
mock.module('@/features/legacy-stores/server/publication-runtime', () => ({
  processRecoveredPublication,
}));
mock.module('@/features/assistant/server/store-changes', () => ({ processStoreChange }));
mock.module('@/features/assistant/server/operations', () => ({
  claimAssistantJob,
  processAssistantJob,
}));
mock.module('@/server/runtime-health', () => ({
  ASSISTANT_HEARTBEAT_INTERVAL_MS: 30_000,
  writeAssistantHeartbeat,
  removeAssistantHeartbeat,
  pruneStaleAssistantHeartbeats: async () => {},
}));
mock.module('@/features/auth/server/maintenance', () => ({
  pruneExpiredAuthRows,
  pruneExpiredRateLimits: async () => {},
}));
mock.module('@/features/staff/server/visit-reconciliation', () => ({
  reconcileMissingVisitExits: async () => null,
}));
mock.module('@/features/support/server/maintenance', () => ({
  runSupportMaintenance: async () => {},
}));
mock.module('@/features/hotmart/server/first-access-email', () => ({
  processHotmartFirstAccessEmail: async () => {},
}));
mock.module('@/server/auth/account-email-queue', () => ({ processAccountEmail: async () => {} }));
mock.module('@/features/brand/server/publication', () => ({ queueAutomaticBrands: async () => 0 }));
mock.module('@/features/brand/server/automatic-brand', () => ({
  processAutomaticBrands: async () => 0,
}));
mock.module('@/features/assistant/server/supplier-sync', () => ({
  syncSupplierFeeds: async () => {},
}));
mock.module('@/features/assistant/server/collection-maintenance', () => ({
  discardAbandonedCollections: async () => 0,
}));
mock.module('@/features/shopee/server/client', () => ({ getShopeeConfiguration: () => null }));
mock.module('@/features/shopee/server/connection', () => ({
  renewExpiringShopeeConnections: async () => {},
}));

const processPendingSellBridgeAccounts = mock(async () => {});
const retryStalledSetups = mock(async () => {});
mock.module('@/features/automatic-store/server/flow', () => ({
  processPendingSellBridgeAccounts,
  retryStalledSetups,
}));

const { runAssistantWorker } = await import('../../scripts/run-assistant-worker');

test('a stop during recovered publication drains that task and skips the other queues', async () => {
  const stop = new AbortController();
  const taskStarted = Promise.withResolvers<void>();
  const taskFinished = Promise.withResolvers<void>();
  processRecoveredPublication.mockImplementationOnce(async () => {
    taskStarted.resolve();
    await taskFinished.promise;
    return true;
  });

  const running = runAssistantWorker(stop, true);
  await taskStarted.promise;
  stop.abort();
  expect(endPool).not.toHaveBeenCalled();
  taskFinished.resolve();
  await running;

  expect(processStoreChange).not.toHaveBeenCalled();
  expect(claimAssistantJob).not.toHaveBeenCalled();
  expect(endPool).toHaveBeenCalledTimes(1);
});

test('a stop during an assistant claim still processes the committed job', async () => {
  const stop = new AbortController();
  const job = { id: 'fixture-job', kind: 'collect' };
  claimAssistantJob.mockImplementationOnce(async () => {
    stop.abort();
    return job;
  });

  await runAssistantWorker(stop, true);

  expect(processAssistantJob).toHaveBeenCalledTimes(1);
  expect(processAssistantJob).toHaveBeenCalledWith(job);
});

test('a stop interrupts the idle wait and removes the heartbeat before closing the pool', async () => {
  const stop = new AbortController();
  const idle = Promise.withResolvers<void>();
  const previousClosures = endPool.mock.calls.length;
  claimAssistantJob.mockImplementationOnce(async () => {
    setImmediate(idle.resolve);
    return undefined;
  });

  const running = runAssistantWorker(stop, false);
  await idle.promise;
  stop.abort();
  const idleTimeout = Promise.withResolvers<never>();
  const timeout = setTimeout(() => idleTimeout.reject(new Error('Worker remained idle.')), 1_000);
  try {
    await Promise.race([running, idleTimeout.promise]);
    expect(removeAssistantHeartbeat.mock.calls).toEqual(writeAssistantHeartbeat.mock.calls);
    expect(endPool).toHaveBeenCalledTimes(previousClosures + 1);
  } finally {
    clearTimeout(timeout);
    await running;
  }
});

test('maintenance failures preserve the SQLSTATE without logging the query or parameters', async () => {
  const cause = new DatabaseError('private database detail', 0, 'error');
  cause.code = '55P03';
  pruneExpiredAuthRows.mockRejectedValueOnce(
    new DrizzleQueryError('select private_data', ['private token'], cause),
  );
  const report = spyOn(console, 'error').mockImplementation(() => {});
  try {
    await runAssistantWorker(new AbortController(), true);
    expect(report.mock.calls).toEqual([
      ['[auth] Expired authentication record cleanup failed (Error 55P03).'],
    ]);
  } finally {
    report.mockRestore();
  }
});

for (const once of [true, false])
  test('shutdown waits for SellBridge and skips the next batch (once=' + once + ')', async () => {
    const stop = new AbortController();
    const started = Promise.withResolvers<void>();
    const finished = Promise.withResolvers<void>();
    const previousClosures = endPool.mock.calls.length;
    const previousRetries = retryStalledSetups.mock.calls.length;
    processPendingSellBridgeAccounts.mockImplementationOnce(async () => {
      started.resolve();
      await finished.promise;
    });
    const running = runAssistantWorker(stop, once);
    await started.promise;
    stop.abort();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(endPool.mock.calls.length).toBe(previousClosures);
    finished.resolve();
    await running;
    expect(endPool.mock.calls.length).toBe(previousClosures + 1);
    expect(retryStalledSetups.mock.calls.length).toBe(previousRetries);
  });
