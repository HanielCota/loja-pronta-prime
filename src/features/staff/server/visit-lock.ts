import { sql } from 'drizzle-orm';
import { revokeSessions } from '@/server/auth/session-revocation';
import type { db } from '@/server/db';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Close this staff member's previous visits before opening a new one. Record abandoned or
 * expired sessions so every recorded start has a corresponding exit.
 */
export async function closeOpenVisits(tx: Transaction, staffId: string): Promise<void> {
  const now = sql`statement_timestamp() at time zone 'UTC'`;
  await revokeSessions(tx, sql`impersonated_by = ${staffId} and expires_at > ${now}`, 'replaced');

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
