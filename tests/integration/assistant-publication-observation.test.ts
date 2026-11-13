import { afterAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { readPublicationObservation } from '@/features/assistant/server/publication-observation';
import { publicationObservationStart } from '@/features/assistant/publication-observation';
import { DAY_MS, type MetricObservation } from '@/features/assistant/model';
import { db } from '@/server/db';
import { shopeeCollectionRuns, shopeeMetricSnapshots, user } from '@/server/db/schema';

const userId = randomUUID();
const itemIds = [50, 10, 20, 30, 40];
const batch = { shopId: 123, applicationId: 'live:123', authorizationId: randomUUID() };

afterAll(async () => {
  await db.delete(user).where(eq(user.id, userId));
  await db.$client.end();
});

test('evaluation endpoints honor gaps, resets, equal timestamps and the completion cutoff', async () => {
  await db
    .insert(user)
    .values({ id: userId, name: 'Evaluation fixture', email: `${userId}@example.invalid` });
  const publishedAt = new Date('2026-01-01T12:00:00.000Z');
  const ids: string[] = [];
  const observations: (MetricObservation | undefined)[][] = [];
  const days = [0, 1, 2, 2, 3, 4, 9, 10];
  for (const [index, day] of days.entries()) {
    const time = new Date(publishedAt.getTime() + day * DAY_MS);
    const id = `00000000-0000-4000-8000-00000000000${index + 1}`;
    ids.push(id);
    await db.insert(shopeeCollectionRuns).values({
      ...batch,
      id,
      userId,
      status: 'completed',
      startedAt: time,
      completedAt: new Date(time.getTime() + (index === 7 ? 2 * DAY_MS : 0)),
    });
    const sample = itemIds.map((itemId): MetricObservation | undefined => {
      if (index === 1 && itemId === 20) {
        return undefined;
      }

      return {
        itemId,
        categoryId: index === 4 && itemId === 10 ? 11 : itemId,
        views: index === 4 && itemId === 20 ? 0 : day * 10,
        title: 'Listing',
        collectedAt: time.toISOString(),
        clicks: null,
        sales: null,
        impressions: null,
      };
    });
    observations.push(sample);
    await db.insert(shopeeMetricSnapshots).values(
      sample.flatMap((row) =>
        row
          ? [
              {
                runId: id,
                itemId: row.itemId,
                categoryId: row.categoryId,
                title: row.title,
                views: row.views,
              },
            ]
          : [],
      ),
    );
  }

  const cutoff = new Date(publishedAt.getTime() + 10 * DAY_MS);
  const { rows } = await readPublicationObservation(userId, batch, publishedAt, itemIds, cutoff);
  const expectedStart = publicationObservationStart(observations.slice(0, 7));
  expect(rows.map(({ item_id }) => item_id)).toEqual(itemIds);
  expect(
    rows.every((row) => row.first_run_id === ids[expectedStart] && row.last_run_id === ids[6]),
  ).toBe(true);
  expect(rows[0]?.elapsed_ms).toBe(5 * DAY_MS);

  await db
    .update(shopeeMetricSnapshots)
    .set({ views: sql`9007199254740992::bigint` })
    .where(eq(shopeeMetricSnapshots.runId, ids[6]!));
  expect(
    (await readPublicationObservation(userId, batch, publishedAt, itemIds, cutoff)).rows,
  ).toEqual([]);
});
