import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { learningLessons, user, userPresence } from '@/server/db/schema';
import { describeDevice } from '@/features/presence/device';
import { describePresence, ONLINE_WINDOW_MS } from '@/features/presence/presence';
import type { DeviceClient } from '@/features/presence/device';
import type { PresenceRow } from '../components/presence-table';
import { requireAdmin } from './access';
import { visiblePresenceCondition } from './presence-visibility';

/** Resolve the lesson titles for every presence row in a single query. */
async function withLessonTitles(
  rows: {
    userId: string;
    name: string;
    email: string;
    path: string;
    lastSeenAt: Date;
    userAgent: string | null;
    device: DeviceClient | null;
  }[],
): Promise<PresenceRow[]> {
  const places = rows.map((row) => ({ row, place: describePresence(row.path) }));
  const lessonIds = [...new Set(places.flatMap(({ place }) => place.lessonId ?? []))];
  const lessons = lessonIds.length
    ? await db
        .select({ id: learningLessons.id, title: learningLessons.title })
        .from(learningLessons)
        .where(inArray(learningLessons.id, lessonIds))
    : [];
  const titles = new Map(lessons.map(({ id, title }) => [id, title]));
  return places.map(({ row, place }) => ({
    ...place,
    userId: row.userId,
    name: row.name,
    email: row.email,
    lastSeenAt: row.lastSeenAt,
    // Rows recorded before device collection can be missing both fields.
    device: row.userAgent || row.device ? describeDevice(row.userAgent, row.device ?? {}) : null,
    deviceClient: row.device ?? {},
    lessonTitle: place.lessonId ? (titles.get(place.lessonId) ?? null) : null,
  }));
}

const presenceColumns = {
  userId: userPresence.userId,
  name: user.name,
  email: user.email,
  path: userPresence.path,
  lastSeenAt: userPresence.lastSeenAt,
  userAgent: userPresence.userAgent,
  device: userPresence.device,
};

/** Cada tela tem o próprio teto de linhas; o total continua sem teto. */
export const ONLINE_LIST_LIMIT = 500;
const ONLINE_PREVIEW_LIMIT = 6;

function onlineCondition(now: Date) {
  return and(
    gte(userPresence.lastSeenAt, new Date(now.getTime() - ONLINE_WINDOW_MS)),
    lte(userPresence.lastSeenAt, now),
    visiblePresenceCondition(),
  );
}

function onlineCountQuery(condition: ReturnType<typeof onlineCondition>) {
  return db
    .select({ total: sql<number>`count(*)::int`.as('total') })
    .from(userPresence)
    .where(condition);
}

export async function countOnlineStudents(now: Date): Promise<number> {
  const [row] = await onlineCountQuery(onlineCondition(now));
  return row?.total ?? 0;
}

/**
 * Return the most recent accounts within the online window and the uncapped total.
 * The same reference time is used for the list, count and relative timestamps.
 */
export async function getOnlineStudents(view: 'full' | 'preview' = 'full'): Promise<{
  now: Date;
  rows: PresenceRow[];
  total: number;
}> {
  await requireAdmin('/admin/online');
  const now = new Date();
  const condition = onlineCondition(now);
  const count = onlineCountQuery(condition).as('online_count');

  // Read both from one snapshot while letting the capped list use the last-seen index.
  const rows = await db
    .select({ ...presenceColumns, total: count.total })
    .from(userPresence)
    .innerJoin(user, eq(userPresence.userId, user.id))
    .crossJoin(count)
    .where(condition)
    .orderBy(desc(userPresence.lastSeenAt), userPresence.userId)
    .limit(view === 'preview' ? ONLINE_PREVIEW_LIMIT : ONLINE_LIST_LIMIT);
  return { now, rows: await withLessonTitles(rows), total: rows[0]?.total ?? 0 };
}

/** Return the last visible activity and the time of the read. */
export async function getLastPresence(
  userId: string,
): Promise<{ now: Date; presence: PresenceRow | null }> {
  await requireAdmin(`/admin/contas/${userId}`);
  const rows = await db
    .select(presenceColumns)
    .from(userPresence)
    .innerJoin(user, eq(userPresence.userId, user.id))
    .where(and(eq(userPresence.userId, userId), visiblePresenceCondition()))
    .limit(1);
  const [row] = await withLessonTitles(rows);
  return { now: new Date(), presence: row ?? null };
}
