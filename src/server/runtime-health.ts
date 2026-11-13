import { db } from './db';

export const ASSISTANT_HEARTBEAT_INTERVAL_MS = 15_000;
const QUERY_TIMEOUT_MS = 2_000;

/** Use PostgreSQL time for both writes and reads so host clocks cannot extend readiness. */
export async function writeAssistantHeartbeat(id: string): Promise<void> {
  const query = {
    text: `insert into runtime_heartbeats (id, service, seen_at)
      values ($1, 'assistant', statement_timestamp())
      on conflict (id) do update set seen_at = excluded.seen_at
      where runtime_heartbeats.service = 'assistant'`,
    values: [id],
    query_timeout: QUERY_TIMEOUT_MS,
  };
  await db.$client.query(query);
}

export async function removeAssistantHeartbeat(id: string): Promise<void> {
  const query = {
    text: `delete from runtime_heartbeats where id = $1 and service = 'assistant'`,
    values: [id],
    query_timeout: QUERY_TIMEOUT_MS,
  };
  await db.$client.query(query);
}

export async function pruneStaleAssistantHeartbeats(): Promise<void> {
  const query = {
    text: `delete from runtime_heartbeats
      where service = 'assistant' and seen_at <= statement_timestamp() - interval '1 hour'`,
    query_timeout: QUERY_TIMEOUT_MS,
  };
  await db.$client.query(query);
}

export async function hasHealthyAssistantWorker() {
  const query = {
    text: `select exists (
      select 1 from runtime_heartbeats
      where service = 'assistant'
        and seen_at > statement_timestamp() - interval '90 seconds'
        and seen_at <= statement_timestamp()
    ) as healthy`,
    query_timeout: QUERY_TIMEOUT_MS,
  };
  const { rows } = await db.$client.query<{ healthy: boolean }>(query);
  return rows[0]?.healthy === true;
}
