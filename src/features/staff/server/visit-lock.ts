import { and, eq, gt, sql } from 'drizzle-orm';
import type { db } from '@/server/db';
import { session, supportImpersonationLog } from '@/server/db/schema';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Close this staff member's previous visits before opening a new one. Record abandoned or
 * expired sessions so every recorded start has a corresponding exit.
 */
export async function closeOpenVisits(tx: Transaction, staffId: string): Promise<void> {
  const now = sql`statement_timestamp() at time zone 'UTC'`;
  const open = await tx
    .delete(session)
    .where(and(eq(session.impersonatedBy, staffId), gt(session.expiresAt, now)))
    .returning({ id: session.id, studentId: session.userId });
  if (open.length > 0) {
    await tx
      .insert(supportImpersonationLog)
      .values(
        open.map((visit) => ({
          kind: 'ended' as const,
          sessionId: visit.id,
          staffId,
          studentId: visit.studentId,
          action: 'nova visita',
        })),
      )
      .onConflictDoNothing();
  }

  await tx.execute(sql`
    insert into support_impersonation_log (kind, session_id, staff_id, student_id, action)
    select 'ended', started.session_id, started.staff_id, started.student_id, 'expirou'
    from support_impersonation_log started
    where started.kind = 'started'
      and started.staff_id = ${staffId}
      and started.session_id is not null
      and not exists (
        select 1 from support_impersonation_log ended
        where ended.kind = 'ended' and ended.session_id = started.session_id
      )
      and not exists (
        select 1 from session
        where session.id = started.session_id and session.expires_at > ${now}
      )
    on conflict do nothing
  `);
}
