import { db } from '@/server/db';
import { queryWithDeadline } from '@/server/db/deadline';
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
  const refreshSeconds = PRESENCE_REFRESH_MS / 1000;

  // Check access after reading the body, in the same statement that writes the heartbeat.
  const result = await queryWithDeadline<{ authorized: boolean }>(db.$client, {
    text: `
    with active_session as (
      select s.user_id, statement_timestamp() at time zone 'UTC' as seen_at
      from session as s
      inner join "user" as account on account.id = s.user_id
      where s.id = $1
        and s.user_id = $2
        and s.impersonated_by is null
        and s.expires_at > statement_timestamp() at time zone 'UTC'
        and account.banned is not true
        and account.must_change_password = false
    ), changed as (
      insert into user_presence (user_id, path, last_seen_at, user_agent, device)
      select user_id, $3, seen_at, $4, $5::jsonb
      from active_session
      on conflict (user_id) do update set
        path = excluded.path,
        last_seen_at = excluded.last_seen_at,
        user_agent = excluded.user_agent,
        device = coalesce(excluded.device, user_presence.device)
      where excluded.last_seen_at > user_presence.last_seen_at
        and (user_presence.path <> excluded.path
          or user_presence.last_seen_at <= excluded.last_seen_at - make_interval(secs => $6))
    )
    select exists (select 1 from active_session) as authorized
    `,
    values: [sessionId, userId, safePath, agent, deviceJson, refreshSeconds],
  });
  return result.rows[0]?.authorized ? 'accepted' : 'unauthorized';
}
