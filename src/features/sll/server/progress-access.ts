import { and, eq, exists, sql } from 'drizzle-orm';
import type { ExpertId } from '@/config/experts';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { isVisitOver } from '@/features/staff/visit-window';
import type { db } from '@/server/db';
import { session, studentProducts, user } from '@/server/db/schema';
import { readStudentExperience } from './experience';

export type ProgressActor = { userId: string; sessionId: string };
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Recheck account, session and expert access after the progress writer acquires its lock. */
export async function currentProgressAccount(
  tx: Transaction,
  actor: ProgressActor,
  expert: ExpertId,
  { allowStaffVisit = true }: { allowStaffVisit?: boolean } = {},
) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${actor.userId}))`);
  const [account] = await tx
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(
      and(
        eq(user.id, actor.userId),
        sql`${user.banned} is not true`,
        eq(user.mustChangePassword, false),
        exists(
          tx
            .select({ id: studentProducts.userId })
            .from(studentProducts)
            .where(
              and(
                eq(studentProducts.userId, actor.userId),
                eq(studentProducts.product, 'sll'),
                effectiveProductAccess(
                  studentProducts.userId,
                  studentProducts.product,
                  sql`statement_timestamp()`,
                ),
              ),
            ),
        ),
      ),
    )
    .for('share');
  if (!account) {
    return null;
  }

  const [active] = await tx
    .select({ impersonatedBy: session.impersonatedBy, createdAt: session.createdAt })
    .from(session)
    .where(
      and(
        eq(session.id, actor.sessionId),
        eq(session.userId, actor.userId),
        sql`${session.expiresAt} > statement_timestamp() at time zone 'UTC'`,
      ),
    )
    .for('share');
  if (!active || (active.impersonatedBy && (!allowStaffVisit || isVisitOver(active.createdAt)))) {
    return null;
  }

  const experience = await readStudentExperience(actor.userId, tx);
  return experience.allowed.includes(expert) ? account : null;
}
