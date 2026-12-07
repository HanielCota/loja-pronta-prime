import { eq, sql, type SQL } from 'drizzle-orm';
import type { db } from '@/server/db';
import { session } from '@/server/db/schema';

const exitActions = {
  expired: 'expirou',
  replaced: 'nova visita',
  blocked: 'conta bloqueada',
  disconnected: 'sessões desconectadas',
  credentialsChanged: 'credenciais alteradas',
} as const;

/** Encerra as sessões escolhidas e, se alguma era visita da equipe, registra a saída com quem a abriu. */
export async function revokeSessions(
  database: Pick<typeof db, 'execute'>,
  condition: SQL,
  reason: keyof typeof exitActions,
): Promise<boolean> {
  const {
    rows: [result],
  } = await database.execute<{ removed: boolean }>(sql`
    with removed as (
      delete from session
      where ${condition}
      returning id, impersonated_by
    ), recorded as (
      insert into support_impersonation_log (kind, session_id, staff_id, student_id, ticket_id, action)
      select 'ended', started.session_id, started.staff_id, started.student_id, started.ticket_id,
        ${exitActions[reason]}
      from removed
      join support_impersonation_log as started on started.session_id = removed.id
      where removed.impersonated_by is not null and started.kind = 'started'
      on conflict do nothing
    )
    select exists (select 1 from removed) as removed
  `);
  return result?.removed === true;
}

export function revokeAccountSessions(
  database: Pick<typeof db, 'execute'>,
  userId: string,
  reason: 'blocked' | 'disconnected' | 'credentialsChanged',
  includeStartedVisits: boolean,
) {
  const ownSessions = eq(session.userId, userId);
  const condition = includeStartedVisits
    ? sql`(${ownSessions} or ${eq(session.impersonatedBy, userId)})`
    : ownSessions;
  return revokeSessions(database, condition, reason);
}
