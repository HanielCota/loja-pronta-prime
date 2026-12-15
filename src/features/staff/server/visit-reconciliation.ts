import { sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { VISIT_SESSION_SECONDS } from '@/lib/visit-window';

const VISIT_RECONCILIATION_BATCH_SIZE = 5_000;
// Dá tempo de uma volta normal registrar o próprio motivo depois de apagar a sessão.
const VISIT_RECONCILIATION_DELAY_SECONDS = VISIT_SESSION_SECONDS + 60;

export type VisitReconciliationCursor = { createdAt: string; id: string };

/**
 * Dá saída às visitas cuja sessão sumiu sem registro, um lote em ordem por vez. Depois da última
 * entrada, recomeça do início.
 */
export async function reconcileMissingVisitExits(
  cursor: VisitReconciliationCursor | null,
): Promise<VisitReconciliationCursor | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local lock_timeout = '2s'`);
    const {
      rows: [last],
    } = await tx.execute<VisitReconciliationCursor>(sql`
      with candidates as materialized (
        select id, created_at, session_id, staff_id, student_id, ticket_id
        from support_impersonation_log
        where kind = 'started' and session_id is not null
          and created_at <= (statement_timestamp() at time zone 'UTC')
            - make_interval(secs => ${VISIT_RECONCILIATION_DELAY_SECONDS})
          ${cursor ? sql`and (created_at, id) > (${cursor.createdAt}::timestamp, ${cursor.id}::uuid)` : sql.empty()}
        order by created_at, id
        limit ${VISIT_RECONCILIATION_BATCH_SIZE}
      ), recorded as (
        insert into support_impersonation_log (kind, session_id, staff_id, student_id, ticket_id, action)
        select 'ended', started.session_id, started.staff_id, started.student_id, started.ticket_id,
          'sessão encerrada sem motivo registrado'
        from candidates started
        where not exists (select 1 from session where session.id = started.session_id)
          and not exists (
            select 1 from support_impersonation_log ended
            where ended.kind = 'ended' and ended.session_id = started.session_id
          )
        order by started.session_id
        on conflict do nothing
      )
      select created_at::text as "createdAt", id
      from candidates
      order by created_at desc, id desc
      limit 1
    `);
    return last ?? null;
  });
}
