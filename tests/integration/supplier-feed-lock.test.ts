import { afterAll, expect, mock, test } from 'bun:test';

const previous = process.env.SUPPLIER_FEEDS;
process.env.SUPPLIER_FEEDS = JSON.stringify([
  {
    id: 'lock-test',
    name: 'Lock test',
    url: 'https://supplier.example/feed',
    imageHosts: ['supplier.example'],
  },
]);
let failUnlock = false;
let failAcquire = false;
let acquired = false;
const releases: boolean[] = [];
let unlocks = 0;
const client = {
  query: async (query: string | { text: string }) => {
    const sql = typeof query === 'string' ? query : query.text;
    if (sql.includes('pg_try_advisory_lock')) {
      if (failAcquire) {
        throw new Error('Connection interrupted during acquisition');
      }

      return { rows: [{ locked: acquired }] };
    }

    if (sql.includes('pg_advisory_unlock')) {
      unlocks++;
      if (failUnlock) {
        throw new Error('Connection interrupted during unlock');
      }

      return { rows: [{ unlocked: true }] };
    }

    return {
      rows: [['test', 'lock-test', 'cd5abc19-f2b7-4fa1-a45c-3d9710e870e9', null, null, null]],
    };
  },
  release: (discard: boolean) => {
    releases.push(discard);
  },
};
mock.module('@/server/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ orderBy: () => ({ limit: async () => [{ userId: 'test' }] }) }),
      }),
    }),
    update: () => ({ set: () => ({ where: async () => {} }) }),
    $client: { connect: async () => client },
  },
}));
const { syncSupplierFeeds } = await import('@/features/assistant/server/supplier-sync');
afterAll(() => {
  if (previous === undefined) delete process.env.SUPPLIER_FEEDS;
  else process.env.SUPPLIER_FEEDS = previous;
});

test('supplier lock contention releases the checked out connection', async () => {
  releases.length = 0;
  unlocks = 0;
  acquired = false;
  await syncSupplierFeeds();
  expect(releases).toEqual([false]);
  expect(unlocks).toBe(0);
});

test('failed supplier unlock discards the connection even when cleanup throws', async () => {
  releases.length = 0;
  unlocks = 0;
  failUnlock = true;
  acquired = true;
  await syncSupplierFeeds({
    download: async () => {
      throw new Error('Feed unavailable');
    },
  });
  expect(releases).toEqual([true]);
  expect(unlocks).toBe(1);
});

test('a lost acquisition response discards the connection without writing a feed result', async () => {
  releases.length = 0;
  unlocks = 0;
  failAcquire = true;
  await syncSupplierFeeds();
  expect(releases).toEqual([true]);
  expect(unlocks).toBe(0);
});
