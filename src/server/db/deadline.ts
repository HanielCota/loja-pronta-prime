import type { Pool, QueryConfig, QueryResultRow } from 'pg';

const CLIENT_QUERY_TIMEOUT_MS = 3_000;

/**
 * Roda uma operação curta com prazo no Postgres (statement_timeout local na transação, que não fica
 * grudado na conexão do pool) e descarta a conexão se o prazo estourar.
 */
export async function queryWithDeadline<Row extends QueryResultRow = QueryResultRow>(
  pool: Pick<Pool, 'connect'>,
  query: QueryConfig,
) {
  const client = await pool.connect();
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
