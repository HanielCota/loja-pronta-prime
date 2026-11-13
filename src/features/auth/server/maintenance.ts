import { sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { session, verification } from '@/server/db/schema';

const AUTH_CLEANUP_BATCH_SIZE = 5_000;

/** Delete one bounded batch of expired counters without waiting for in-flight attempts. */
export async function pruneExpiredRateLimits(): Promise<void> {
  await db.execute(sql`
    with expired as (
      select key from rate_limits
      where expire < (statement_timestamp() at time zone 'UTC') - interval '1 hour'
      order by expire, key
      limit 5000
      for update skip locked
    )
    delete from rate_limits as counters
    using expired where counters.key = expired.key
  `);
}

/**
 * Prune old auth records and expired Shopee authorization states outside request handling.
 */
export async function pruneExpiredAuthRows(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return;
  }

  // Passado o prazo de volta, a visita some e a saída fica registrada no mesmo comando.
  await db.execute(sql`
    with expired as (
      select id from session
      where impersonated_by is not null
        and expires_at <= (statement_timestamp() at time zone 'UTC')
      order by expires_at, id
      limit ${AUTH_CLEANUP_BATCH_SIZE}
      for update skip locked
    ), removed as (
      delete from session as visits
      using expired where visits.id = expired.id
      returning visits.id
    )
    insert into support_impersonation_log (kind, session_id, staff_id, student_id, ticket_id, action)
    select 'ended', started.session_id, started.staff_id, started.student_id, started.ticket_id, 'expirou'
    from removed
    join support_impersonation_log as started on started.session_id = removed.id
    where started.kind = 'started'
    on conflict do nothing
  `);

  for (const table of [session, verification]) {
    if (signal?.aborted) {
      return;
    }

    await db.execute(sql`
      with expired as (
        select ${table.id} as id from ${table}
        where ${table.expiresAt} < (statement_timestamp() at time zone 'UTC') - interval '7 days'
          ${table === session ? sql`and ${session.impersonatedBy} is null` : sql.empty()}
        order by ${table.expiresAt}, ${table.id}
        limit ${AUTH_CLEANUP_BATCH_SIZE}
        for update skip locked
      )
      delete from ${table}
      using expired where ${table.id} = expired.id
    `);
  }

  if (signal?.aborted) {
    return;
  }

  await db.execute(sql`
    with expired as (
      select state_hash from shopee_authorization_states
      where expires_at <= statement_timestamp()
      order by expires_at, state_hash
      limit ${AUTH_CLEANUP_BATCH_SIZE}
      for update skip locked
    )
    delete from shopee_authorization_states as states
    using expired where states.state_hash = expired.state_hash
  `);
}
