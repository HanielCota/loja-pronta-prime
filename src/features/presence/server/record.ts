import { sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { session, user, userPresence } from '@/server/db/schema';
import { deviceClientSchema } from '../device';
import { normalizePresencePath, PRESENCE_REFRESH_MS } from '../presence';

/**
 * Keep the latest page and device. Ignore invalid device details while keeping the heartbeat.
 */
export async function recordPresence({
  userId,
  sessionId,
  path,
  device,
  userAgent,
}: {
  userId: string;
  sessionId: string;
  path: unknown;
  device: unknown;
  userAgent: string | null;
}): Promise<'accepted' | 'invalid' | 'unauthorized'> {
  const safePath = normalizePresencePath(path);
  if (!safePath) {
    return 'invalid';
  }

  const parsedDevice = deviceClientSchema.safeParse(device);
  const deviceJson = parsedDevice.success ? JSON.stringify(parsedDevice.data) : null;
  const agent = userAgent?.slice(0, 512) ?? null;

  // Check access after reading the body, in the same statement that writes the heartbeat.
  const result = await db.execute<{ authorized: boolean }>(sql`
    with active_session as (
      select ${session.userId} as user_id, statement_timestamp() at time zone 'UTC' as seen_at
      from ${session}
      inner join ${user} on ${user.id} = ${session.userId}
      where ${session.id} = ${sessionId}
        and ${session.userId} = ${userId}
        and ${session.impersonatedBy} is null
        and ${session.expiresAt} > statement_timestamp() at time zone 'UTC'
        and ${user.banned} is not true
        and ${user.mustChangePassword} = false
    ), changed as (
      insert into ${userPresence} (user_id, path, last_seen_at, user_agent, device)
      select user_id, ${safePath}, seen_at, ${agent}, ${deviceJson}::jsonb
      from active_session
      on conflict (user_id) do update set
        path = excluded.path,
        last_seen_at = excluded.last_seen_at,
        user_agent = excluded.user_agent,
        device = coalesce(excluded.device, ${userPresence.device})
      where excluded.last_seen_at > ${userPresence.lastSeenAt}
        and (${userPresence.path} <> excluded.path
          or ${userPresence.lastSeenAt} <= excluded.last_seen_at - make_interval(secs => ${PRESENCE_REFRESH_MS / 1000}))
    )
    select exists (select 1 from active_session) as authorized
  `);
  return result.rows[0]?.authorized ? 'accepted' : 'unauthorized';
}
