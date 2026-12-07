import { afterAll, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '@/server/db/schema';

const applicationName = `learning-order-${randomUUID()}`;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  application_name: applicationName,
});
const db = drizzle(pool, { schema });
mock.module('@/server/db', () => ({ db }));
mock.module('@/features/admin/server/access', () => ({ requireAdmin: async () => ({}) }));
mock.module('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const {
  archiveLearningNode,
  moveLearningNode,
  reorderLearningNodes,
  restoreLearningNode,
  saveLearningNode,
  setFeaturedCourse,
} = await import('@/features/admin/server/structure-actions');

const { archiveSllBanner, reorderSllBanners, restoreSllBanner } =
  await import('@/features/admin/server/banner-actions');
const {
  archiveSllResource,
  publishSllResource,
  reorderSllResources,
  restoreSllResource,
  saveSllResource,
} = await import('@/features/admin/server/resource-actions');

const banners: string[] = [];
const resources: string[] = [];
const fixtureIds: string[] = [];
const fixturePrefix = `ordering-${randomUUID()}`;
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) {
    data.set(key, value);
  }

  return data;
};

async function track(kind: 'welcome' | 'method' | 'complementary_course', position: number) {
  const id = randomUUID();
  fixtureIds.push(id);
  await db.insert(schema.learningTracks).values({ id, kind, slug: id, title: id, position });
  return id;
}

async function trackPositions(ids: string[]) {
  const result = await pool.query<{ id: string; position: number }>(
    'select id, position from learning_tracks where id = any($1::uuid[]) order by position, id',
    [ids],
  );
  return result.rows;
}

async function waitForQueuedWriters(count: number) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const result = await pool.query(
      "select 1 from pg_stat_activity where application_name = $1 and wait_event = 'advisory'",
      [applicationName],
    );
    if (result.rows.length >= count) {
      return;
    }

    await Bun.sleep(20);
  }

  throw new Error(`Expected ${count} writers to wait for the collection lock.`);
}

afterAll(async () => {
  await pool.query('delete from learning_tracks where id = any($1::uuid[]) or slug like $2', [
    fixtureIds,
    `${fixturePrefix}%`,
  ]);
  await pool.query('delete from learning_node_drafts where node_id = any($1::uuid[])', [resources]);
  await pool.query('delete from learning_node_history where node_id = any($1::uuid[])', [
    resources,
  ]);
  await pool.query('delete from learning_banners where id = any($1::uuid[])', [banners]);
  await pool.query('delete from learning_resources where id = any($1::uuid[])', [resources]);
  await pool.end();
});

test('a move stays within its track kind and repairs tied positions', async () => {
  const first = await track('welcome', 14);
  const other = await track('method', 15);
  const second = await track('welcome', 16);
  expect(
    (await moveLearningNode(form({ kind: 'track', nodeId: first, direction: 'down' }))).saved,
  ).toBe(true);
  expect(await trackPositions([first, second, other])).toEqual([
    { id: second, position: 0 },
    { id: first, position: 1 },
    { id: other, position: 15 },
  ]);
  await pool.query('update learning_tracks set position = 20 where id = any($1::uuid[])', [
    [first, second],
  ]);
  const before = await trackPositions([first, second]);
  expect(
    (await moveLearningNode(form({ kind: 'track', nodeId: before[0]!.id, direction: 'down' })))
      .saved,
  ).toBe(true);
  expect(await trackPositions([first, second])).toEqual([
    { id: before[1]!.id, position: 0 },
    { id: before[0]!.id, position: 1 },
  ]);
});

test('a drag rejects mixed track kinds and duplicate IDs with different casing', async () => {
  const first = await track('complementary_course', 12);
  const second = await track('complementary_course', 13);
  const other = await track('method', 30);
  const mixed = form({ kind: 'track', trackKind: 'complementary_course' });
  mixed.append('id', first);
  mixed.append('id', other);
  expect((await reorderLearningNodes(mixed)).saved).toBe(false);
  const duplicate = form({ kind: 'track' });
  duplicate.append('id', first);
  duplicate.append('id', first.toUpperCase());
  expect((await reorderLearningNodes(duplicate)).saved).toBe(false);
  const valid = form({ kind: 'track', trackKind: 'complementary_course' });
  valid.append('id', second.toUpperCase());
  valid.append('id', first);
  expect((await reorderLearningNodes(valid)).saved).toBe(true);
  expect(await trackPositions([first, second, other])).toEqual([
    { id: second, position: 0 },
    { id: first, position: 1 },
    { id: other, position: 30 },
  ]);
});

test('overlapping moves apply to the latest sibling order', async () => {
  const parentId = await track('method', 50);
  const ids = [randomUUID(), randomUUID(), randomUUID()] as const;
  await db
    .insert(schema.learningStages)
    .values(ids.map((id, position) => ({ id, trackId: parentId, slug: id, title: id, position })));
  const move = (id: string) =>
    moveLearningNode(form({ kind: 'stage', parentId, nodeId: id, direction: 'down' }));
  const blocker = await pool.connect();
  const pending: Array<ReturnType<typeof moveLearningNode>> = [];
  try {
    await blocker.query('begin');
    await blocker.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `learning-collection:stage:${parentId}`,
    ]);
    pending.push(move(ids[0]));
    await waitForQueuedWriters(1);
    pending.push(move(ids[0]));
    await waitForQueuedWriters(2);
    await blocker.query('commit');
    expect((await Promise.all(pending)).every(({ saved }) => saved)).toBe(true);
    const stages = await pool.query<{ id: string }>(
      'select id from learning_stages where track_id = $1 order by position',
      [parentId],
    );
    expect(stages.rows.map(({ id }) => id)).toEqual([ids[1], ids[2], ids[0]]);
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await Promise.allSettled(pending);
  }
}, 15_000);

test('simultaneous creates and restores allocate distinct slugs and positions', async () => {
  const archived = await track('method', 70);
  expect((await archiveLearningNode(form({ kind: 'track', nodeId: archived }))).saved).toBe(true);
  const createForm = form({ kind: 'track', trackKind: 'method', title: fixturePrefix });
  const restoreForm = form({ kind: 'track', nodeId: archived.toUpperCase() });
  const blocker = await pool.connect();
  const pending: Array<Promise<{ saved: boolean }>> = [];
  try {
    await blocker.query('begin');
    await blocker.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
      'learning-collection:track:root',
    ]);
    pending.push(
      saveLearningNode({ saved: false, message: '' }, createForm),
      saveLearningNode({ saved: false, message: '' }, createForm),
      restoreLearningNode(restoreForm),
      restoreLearningNode(restoreForm),
    );
    await waitForQueuedWriters(4);
    await blocker.query('commit');
    const results = await Promise.all(pending);
    expect(results.slice(0, 2).every(({ saved }) => saved)).toBe(true);
    expect(results.slice(2).filter(({ saved }) => saved)).toHaveLength(1);
    const live = await pool.query<{ slug: string; position: number }>(
      'select slug, position from learning_tracks where (id = $1 or slug like $2) and archived_at is null',
      [archived, `${fixturePrefix}%`],
    );
    expect(live.rows.map(({ slug }) => slug).toSorted()).toEqual(
      [archived, fixturePrefix, `${fixturePrefix}-2`].toSorted(),
    );
    expect(new Set(live.rows.map(({ position }) => position)).size).toBe(3);
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await Promise.allSettled(pending);
  }
}, 15_000);

test('simultaneous featured toggles observe the committed state', async () => {
  const id = await track('complementary_course', 25);
  const data = form({ nodeId: id });
  const blocker = await pool.connect();
  const pending: Array<ReturnType<typeof setFeaturedCourse>> = [];
  try {
    await blocker.query('begin');
    await blocker.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
      'learning-collection:track:root',
    ]);
    pending.push(setFeaturedCourse(data), setFeaturedCourse(data));
    await waitForQueuedWriters(2);
    await blocker.query('commit');
    expect((await Promise.all(pending)).map(({ message }) => message).toSorted()).toEqual(
      ['Curso definido como destaque.', 'Destaque removido.'].toSorted(),
    );
    const current = await pool.query<{ featured: boolean }>(
      'select featured from learning_tracks where id = $1',
      [id],
    );
    expect(current.rows[0]?.featured).toBe(false);
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await Promise.allSettled(pending);
  }
}, 15_000);

for (const kind of ['banner', 'resource'] as const) {
  test(`${kind}: a drag queued after archive rejects the stale list`, async () => {
    const ids = [randomUUID(), randomUUID(), randomUUID()] as const;
    const groupKey = `group-${randomUUID()}`;
    const rows = ids.map((id, position) => ({
      id,
      slug: id,
      title: id,
      position,
      description: 'Fixture',
    }));
    if (kind === 'banner') {
      banners.push(...ids);
      await db
        .insert(schema.learningBanners)
        .values(rows.map((row) => ({ ...row, buttonLabel: 'Open', destination: '/sll' })));
    } else {
      resources.push(...ids);
      await db
        .insert(schema.learningResources)
        .values(rows.map((row) => ({ ...row, groupKey, groupTitle: 'Fixture' })));
    }

    const archive = kind === 'banner' ? archiveSllBanner : archiveSllResource;
    const restore = kind === 'banner' ? restoreSllBanner : restoreSllResource;
    const reorder = kind === 'banner' ? reorderSllBanners : reorderSllResources;
    const selection = form({ id: ids[1] });
    const staleOrder = form({ groupKey });
    for (const id of ids.toReversed()) {
      staleOrder.append('id', id);
    }

    const blocker = await pool.connect();
    const pending: Array<Promise<{ saved: boolean }>> = [];
    try {
      await blocker.query('begin');
      await blocker.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `learning-collection:${kind}:root`,
      ]);
      pending.push(archive(selection));
      await waitForQueuedWriters(1);
      pending.push(reorder(staleOrder));
      await waitForQueuedWriters(2);
      await blocker.query('commit');
      expect((await Promise.all(pending)).map(({ saved }) => saved)).toEqual([true, false]);

      const freshOrder = form({ groupKey });
      freshOrder.append('id', ids[2].toUpperCase());
      freshOrder.append('id', ids[0]);
      expect((await reorder(freshOrder)).saved).toBe(true);
      const table = kind === 'banner' ? schema.learningBanners : schema.learningResources;
      const stored = await db
        .select({ id: table.id, position: table.position })
        .from(table)
        .where(inArray(table.id, [...ids]));
      expect(Object.fromEntries(stored.map(({ id, position }) => [id, position]))).toEqual({
        [ids[0]]: 1,
        [ids[1]]: 1,
        [ids[2]]: 0,
      });
      expect((await restore(selection)).saved).toBe(true);
    } finally {
      await blocker.query('rollback');
      blocker.release();
      await Promise.allSettled(pending);
    }
  }, 15_000);
}

test('concurrent resource creation preserves unique slugs and all draft lesson links', async () => {
  const trackId = await track('complementary_course', 10);
  const stageId = randomUUID();
  const moduleId = randomUUID();
  const lessons = [randomUUID(), randomUUID()];
  await db
    .insert(schema.learningStages)
    .values({ id: stageId, slug: stageId, title: 'Fixture', trackId });
  await db
    .insert(schema.learningModules)
    .values({ id: moduleId, slug: moduleId, title: 'Fixture', stageId });
  await db
    .insert(schema.learningLessons)
    .values(lessons.map((id) => ({ id, moduleId, slug: id, title: id })));
  const title = `resource-${randomUUID()}`;
  const data = form({ title, groupTitle: title, description: 'Fixture', position: '999' });
  data.append('relatedLessonId', lessons[0]!.toUpperCase());
  data.append('relatedLessonId', lessons[1]!);
  const previous = { saved: false, message: '' };
  const created = await Promise.all([
    saveSllResource(previous, data),
    saveSllResource(previous, data),
  ]);
  for (const result of created) {
    if (result.resourceId) {
      resources.push(result.resourceId);
    }
    expect(result.saved).toBe(true);
  }

  const createdIds = created.map(({ resourceId }) => resourceId!);
  const slugs = await db
    .select({ slug: schema.learningResources.slug })
    .from(schema.learningResources)
    .where(inArray(schema.learningResources.id, createdIds));
  expect(slugs.map(({ slug }) => slug).toSorted()).toEqual([title, `${title}-2`]);
  for (const id of createdIds) {
    expect((await publishSllResource(form({ id }))).saved).toBe(true);
  }

  const links = await db
    .select()
    .from(schema.learningResourceLessons)
    .where(inArray(schema.learningResourceLessons.resourceId, createdIds));
  expect(links).toHaveLength(4);
});
