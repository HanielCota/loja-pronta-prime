import { sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { revokeSessions } from '@/server/auth/session-revocation';
import {
  blingAuthorizationStates,
  session,
  shopeeAuthorizationStates,
  verification,
} from '@/server/db/schema';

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
 * Prune old auth records and expired marketplace (Shopee and Bling) authorization states outside
 * request handling.
 */
export async function pruneExpiredAuthRows(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return;
  }

  // Passado o prazo de volta, a visita some e a saída fica registrada no mesmo comando.
  await revokeSessions(
    db,
    sql`session.id in (
      select id from session
      where impersonated_by is not null
        and expires_at <= (statement_timestamp() at time zone 'UTC')
      order by expires_at, id
      limit ${AUTH_CLEANUP_BATCH_SIZE}
      for update skip locked
    )`,
    'expired',
  );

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

  for (const table of [shopeeAuthorizationStates, blingAuthorizationStates]) {
    if (signal?.aborted) {
      return;
    }

    await db.execute(sql`
      with expired as (
        select ${table.stateHash} as state_hash from ${table}
        where ${table.expiresAt} <= statement_timestamp()
        order by ${table.expiresAt}, ${table.stateHash}
        limit ${AUTH_CLEANUP_BATCH_SIZE}
        for update skip locked
      )
      delete from ${table}
      using expired where ${table.stateHash} = expired.state_hash
    `);
  }
}
