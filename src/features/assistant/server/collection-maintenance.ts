import { and, asc, eq, isNull, notExists, or, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { assistantJobs, shopeeCollectionRuns, shopeeMetricSnapshots } from '@/server/db/schema';

const MAINTENANCE_BATCH_SIZE = 10;

/** Recover unpublished runs from interrupted workers while preserving completed history. */
export async function discardAbandonedCollections(): Promise<number> {
  const owner = db
    .select({ id: assistantJobs.id })
    .from(assistantJobs)
    .where(
      and(
        eq(assistantJobs.userId, shopeeCollectionRuns.userId),
        eq(assistantJobs.kind, 'collect'),
        eq(assistantJobs.status, 'running'),
        sql`${assistantJobs.leaseUntil} > statement_timestamp()`,
        or(
          isNull(shopeeCollectionRuns.jobAttempt),
          and(
            eq(assistantJobs.id, shopeeCollectionRuns.jobId),
            eq(assistantJobs.attempts, shopeeCollectionRuns.jobAttempt),
          ),
        ),
      ),
    );
  const abandoned = await db
    .select({ id: shopeeCollectionRuns.id, jobId: shopeeCollectionRuns.jobId })
    .from(shopeeCollectionRuns)
    .where(
      and(
        eq(shopeeCollectionRuns.status, 'running'),
        // Unlinked historical runs may have started before a rolling deployment.
        or(
          sql`${shopeeCollectionRuns.jobAttempt} is not null`,
          sql`${shopeeCollectionRuns.startedAt} < statement_timestamp() - interval '1 day'`,
        ),
        notExists(owner),
      ),
    )
    .orderBy(asc(shopeeCollectionRuns.startedAt), asc(shopeeCollectionRuns.id))
    .limit(MAINTENANCE_BATCH_SIZE);

  let discarded = 0;
  for (const candidate of abandoned) {
    discarded += await db.transaction(async (tx) => {
      // Match the worker's job-before-run lock order. A busy job gets another chance later.
      if (candidate.jobId) {
        const [job] = await tx
          .select({ id: assistantJobs.id })
          .from(assistantJobs)
          .where(eq(assistantJobs.id, candidate.jobId))
          .for('update', { skipLocked: true });
        if (!job) {
          return 0;
        }
      }

      const [discardedRun] = await tx
        .update(shopeeCollectionRuns)
        .set({ status: 'failed', failure: 'interrupted', completedAt: sql`statement_timestamp()` })
        .where(
          and(
            eq(shopeeCollectionRuns.id, candidate.id),
            eq(shopeeCollectionRuns.status, 'running'),
            notExists(owner),
          ),
        )
        .returning({ id: shopeeCollectionRuns.id });
      if (!discardedRun) {
        return 0;
      }

      await tx
        .delete(shopeeMetricSnapshots)
        .where(eq(shopeeMetricSnapshots.runId, discardedRun.id));
      return 1;
    });
  }

  return discarded;
}
