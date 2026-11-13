import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { assistantJobs } from '@/server/db/schema';

export type AssistantJob = typeof assistantJobs.$inferSelect;
export type AssistantJobAttempt = Pick<AssistantJob, 'id' | 'userId' | 'attempts'>;

export class AssistantJobLeaseLostError extends Error {}

function assistantJobAttempt(job: AssistantJobAttempt) {
  return and(
    eq(assistantJobs.id, job.id),
    eq(assistantJobs.userId, job.userId),
    eq(assistantJobs.status, 'running'),
    eq(assistantJobs.attempts, job.attempts),
  );
}

export function activeAssistantJobLease(job: AssistantJobAttempt) {
  return and(assistantJobAttempt(job), sql`${assistantJobs.leaseUntil} > clock_timestamp()`);
}

export async function renewAssistantJobLease(job: AssistantJobAttempt): Promise<boolean> {
  const [current] = await db
    .update(assistantJobs)
    .set({ leaseUntil: sql`clock_timestamp() + interval '5 minutes'` })
    .where(activeAssistantJobLease(job))
    .returning({ id: assistantJobs.id });
  return Boolean(current);
}

/** Lock the current attempt before committing local effects. */
export async function requireAssistantJobLease(
  tx: Pick<typeof db, 'execute'>,
  job: AssistantJobAttempt,
): Promise<void> {
  const result = await tx.execute<{ active: boolean }>(sql`
    with locked_attempt as materialized (
      select ${assistantJobs.leaseUntil} as lease_until
      from ${assistantJobs}
      where ${assistantJobAttempt(job)}
      for update
    )
    select lease_until > clock_timestamp() as active from locked_attempt
  `);
  if (result.rows[0]?.active !== true) {
    throw new AssistantJobLeaseLostError();
  }
}
