import { and, asc, desc, eq, isNull, like, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  learningBanners,
  learningLessons,
  learningModules,
  learningResources,
  learningStages,
  learningTracks,
} from '@/server/db/schema';
import type { LearningNodeKind, LearningTrackKind } from '../structure-types';
import { learningSlugFromTitle } from '../structure-rules';
import type { DbTransaction } from './node-drafts';

export const learningNodeTables = {
  track: learningTracks,
  stage: learningStages,
  module: learningModules,
  lesson: learningLessons,
} as const;

type CollectionKind = LearningNodeKind | 'banner' | 'resource';
const collectionTables = {
  ...learningNodeTables,
  banner: learningBanners,
  resource: learningResources,
};

const parentColumns = {
  track: undefined,
  banner: undefined,
  resource: learningResources.groupKey,
  stage: learningStages.trackId,
  module: learningModules.stageId,
  lesson: learningLessons.moduleId,
} as const;

/** Use a root lock for collections that share slug allocation or can update multiple items. */
export async function lockLearningCollection(
  tx: DbTransaction,
  kind: CollectionKind,
  parentId: string | null,
) {
  const key = `learning-collection:${kind}:${parentId?.toLowerCase() ?? 'root'}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
}

function collectionScope(kind: CollectionKind, parentId: string | null) {
  const parentColumn = parentColumns[kind];
  return parentColumn && parentId ? eq(parentColumn, parentId) : undefined;
}

export async function readLearningCollection(
  tx: DbTransaction,
  kind: CollectionKind,
  parentId: string | null,
  trackKind?: LearningTrackKind,
) {
  const table = collectionTables[kind];
  return tx
    .select({ id: table.id })
    .from(table)
    .where(
      and(
        collectionScope(kind, parentId),
        isNull(table.archivedAt),
        trackKind ? eq(learningTracks.kind, trackKind) : undefined,
      ),
    )
    .orderBy(asc(table.position), asc(table.id));
}

export async function readLearningNodeParent(
  tx: DbTransaction,
  kind: LearningNodeKind,
  id: string,
): Promise<string | null | undefined> {
  const parentColumn = parentColumns[kind];
  if (!parentColumn) {
    return null;
  }

  const table = learningNodeTables[kind];
  const [node] = await tx.select({ parentId: parentColumn }).from(table).where(eq(table.id, id));
  return node?.parentId;
}

export async function nextLearningPosition(
  tx: DbTransaction,
  kind: LearningNodeKind,
  parentId: string | null,
) {
  const table = learningNodeTables[kind];
  const [last] = await tx
    .select({ position: table.position })
    .from(table)
    .where(and(collectionScope(kind, parentId), isNull(table.archivedAt)))
    .orderBy(desc(table.position))
    .limit(1);
  return (last?.position ?? -1) + 1;
}

export async function availableLearningSlug(
  tx: DbTransaction,
  kind: CollectionKind,
  parentId: string | null,
  title: string,
) {
  const table = collectionTables[kind];
  const base = learningSlugFromTitle(title);
  const rows = await tx
    .select({ slug: table.slug })
    .from(table)
    .where(
      and(collectionScope(kind, parentId), or(eq(table.slug, base), like(table.slug, `${base}-%`))),
    );
  const taken = new Set(rows.map(({ slug }) => slug));
  if (!taken.has(base)) {
    return base;
  }

  for (let suffix = 2; suffix < 10_000; suffix++) {
    const candidate = `${base}-${suffix}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }

  throw new Error('Could not allocate a unique learning content slug.');
}

/** Use one set-based write and leave timestamps alone for rows already in position. */
export async function writeLearningOrder(
  tx: DbTransaction,
  kind: CollectionKind,
  orderedIds: readonly string[],
) {
  const table = collectionTables[kind];
  await tx.execute(sql`
    update ${table}
    set position = (ordering.ordinal - 1)::integer,
        updated_at = statement_timestamp() at time zone 'UTC'
    from unnest(${sql.param(orderedIds)}::uuid[]) with ordinality as ordering(id, ordinal)
    where ${table.id} = ordering.id
      and ${table.position} is distinct from (ordering.ordinal - 1)::integer
  `);
}

const orderSchema = z.array(z.uuid()).min(2);

export function parseLearningOrder(form: FormData): Set<string> | null {
  const parsed = orderSchema.safeParse(form.getAll('id'));
  if (!parsed.success) {
    return null;
  }

  const ids = new Set(parsed.data.map((id) => id.toLowerCase()));
  return ids.size === parsed.data.length ? ids : null;
}

export function matchesLearningCollection(
  rows: { id: string }[],
  order: ReadonlySet<string>,
): boolean {
  return rows.length === order.size && rows.every(({ id }) => order.has(id));
}
