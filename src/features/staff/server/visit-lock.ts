import { and, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { Client } from 'pg';
import { env } from '@/config/env';
import { db } from '@/server/db';
import { session } from '@/server/db/schema';
import { recordVisitStep } from './visit-log';

/**
 * Serialize visit creation for each staff member across replicas. A dedicated connection holds
 * the lock so Better Auth can still use the application pool.
 */
export async function withStaffVisitLock<Result>(
  staffId: string,
  run: () => Promise<Result>,
): Promise<Result> {
  const client = new Client({
    connectionString: env.DATABASE_URL,
    connectionTimeoutMillis: 5_000,
    // Give up after ten seconds if another visit still holds the lock.
    options: '-c lock_timeout=10000',
  });
  // A dropped lock connection must not emit an unhandled error.
  client.on('error', (error) =>
    console.error('[support] Staff visit lock connection failed.', { errorKind: error.name }),
  );
  try {
    await client.connect();
    await client.query('select pg_advisory_lock(hashtext($1))', [`support-visit:${staffId}`]);
    return await run();
  } finally {
    // Closing the session releases its advisory lock.
    await client.end().catch((error: unknown) =>
      console.error('[support] Could not close the staff visit lock connection.', {
        errorKind: error instanceof Error ? error.name : typeof error,
      }),
    );
  }
}

/**
 * Close this staff member's previous visits before opening a new one. Record abandoned or
 * expired sessions so every recorded start has a corresponding exit.
 */
export async function closeOpenVisits(staffId: string): Promise<void> {
  const open = await db
    .delete(session)
    .where(
      and(
        isNotNull(session.impersonatedBy),
        eq(session.impersonatedBy, staffId),
        gt(session.expiresAt, new Date()),
      ),
    )
    .returning({ id: session.id, studentId: session.userId });
  for (const visit of open) {
    await recordVisitStep({
      kind: 'ended',
      sessionId: visit.id,
      staffId,
      studentId: visit.studentId,
      action: 'nova visita',
    });
  }
  await db.execute(sql`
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
        where session.id = started.session_id and session.expires_at > now()
      )
    on conflict do nothing
  `);
}
