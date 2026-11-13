import { db } from './db';
import { queryWithDeadline } from './db/deadline';

export const ASSISTANT_HEARTBEAT_INTERVAL_MS = 15_000;

/** Use PostgreSQL time for both writes and reads so host clocks cannot extend readiness. */
export async function writeAssistantHeartbeat(id: string): Promise<void> {
  await queryWithDeadline(db.$client, {
    text: `insert into runtime_heartbeats (id, service, seen_at)
      values ($1, 'assistant', statement_timestamp())
      on conflict (id) do update set seen_at = excluded.seen_at
      where runtime_heartbeats.service = 'assistant'`,
    values: [id],
  });
}

export async function removeAssistantHeartbeat(id: string): Promise<void> {
  await queryWithDeadline(db.$client, {
    text: `delete from runtime_heartbeats where id = $1 and service = 'assistant'`,
    values: [id],
  });
}

export async function pruneStaleAssistantHeartbeats(): Promise<void> {
  await queryWithDeadline(db.$client, {
    text: `with stale as (
      select id from runtime_heartbeats
      where service = 'assistant' and seen_at <= statement_timestamp() - interval '1 hour'
      order by seen_at, id
      limit 5000
      for update skip locked
    )
    delete from runtime_heartbeats as heartbeats
    using stale where heartbeats.id = stale.id`,
  });
}

export async function hasHealthyAssistantWorker() {
  const { rows } = await queryWithDeadline<{ healthy: boolean }>(db.$client, {
    text: `select exists (
      select 1 from runtime_heartbeats
      where service = 'assistant'
        and seen_at > statement_timestamp() - interval '90 seconds'
        and seen_at <= statement_timestamp()
    ) as healthy`,
  });
  return rows[0]?.healthy === true;
}
