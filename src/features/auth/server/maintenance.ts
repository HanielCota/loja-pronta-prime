import { lt, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { session, verification } from '@/server/db/schema';

const DAY_MS = 24 * 60 * 60 * 1000;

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
export async function pruneExpiredAuthRows(now = new Date()): Promise<void> {
  const limit = new Date(now.getTime() - 7 * DAY_MS);
  await db.delete(session).where(lt(session.expiresAt, limit));
  await db.delete(verification).where(lt(verification.expiresAt, limit));
  await db.execute(sql`
    with expired as (
      select state_hash from shopee_authorization_states
      where expires_at <= statement_timestamp()
      order by expires_at, state_hash
      limit 5000
      for update skip locked
    )
    delete from shopee_authorization_states as states
    using expired where states.state_hash = expired.state_hash
  `);
}
