import type { QueryConfig, QueryResultRow } from 'pg';
import { db } from './db';

export const ASSISTANT_HEARTBEAT_INTERVAL_MS = 15_000;
const CLIENT_QUERY_TIMEOUT_MS = 3_000;

/** Limita o trabalho no Postgres e descarta a conexão se a sonda não terminar a tempo. */
async function heartbeatQuery<Row extends QueryResultRow = QueryResultRow>(query: QueryConfig) {
  const client = await db.$client.connect();
  const begin = {
    text: "begin; set local statement_timeout = '2s'",
    query_timeout: CLIENT_QUERY_TIMEOUT_MS,
  };
  const operation = { ...query, query_timeout: CLIENT_QUERY_TIMEOUT_MS };
  const commit = { text: 'commit', query_timeout: CLIENT_QUERY_TIMEOUT_MS };
  let discard = true;
  try {
    await client.query(begin);
    const result = await client.query<Row>(operation);
    await client.query(commit);
    discard = false;
    return result;
  } finally {
    // O tempo esgotado no cliente pode deixar um comando rodando ou uma transação aberta.
    client.release(discard);
  }
}

/** Use PostgreSQL time for both writes and reads so host clocks cannot extend readiness. */
export async function writeAssistantHeartbeat(id: string): Promise<void> {
  await heartbeatQuery({
    text: `insert into runtime_heartbeats (id, service, seen_at)
      values ($1, 'assistant', statement_timestamp())
      on conflict (id) do update set seen_at = excluded.seen_at
      where runtime_heartbeats.service = 'assistant'`,
    values: [id],
  });
}

export async function removeAssistantHeartbeat(id: string): Promise<void> {
  await heartbeatQuery({
    text: `delete from runtime_heartbeats where id = $1 and service = 'assistant'`,
    values: [id],
  });
}

export async function pruneStaleAssistantHeartbeats(): Promise<void> {
  await heartbeatQuery({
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
  const { rows } = await heartbeatQuery<{ healthy: boolean }>({
    text: `select exists (
      select 1 from runtime_heartbeats
      where service = 'assistant'
        and seen_at > statement_timestamp() - interval '90 seconds'
        and seen_at <= statement_timestamp()
    ) as healthy`,
  });
  return rows[0]?.healthy === true;
}
