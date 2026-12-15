import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { env } from '@/config/env';
import { errorMetadata } from '@/lib/error-metadata';
import { databaseErrorMetadata } from './error';
import * as schema from './schema';

function createPool(): Pool {
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    // Limita a espera de uma requisição quando o banco está fora do ar.
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    // Banco e aplicação em UTC, para as colunas sem fuso baterem com as datas do código.
    // Teto para consulta e para transação parada: um bloqueio preso não segura a conexão para
    // sempre. Folgado (2 min) para não cortar trabalho legítimo dos jobs; caminhos curtos usam
    // prazos locais menores (lock_timeout, deadline.ts).
    options:
      '-c timezone=UTC -c statement_timeout=120000 -c idle_in_transaction_session_timeout=120000',
  });
  // Erro em conexão parada: o pool troca o socket sem derrubar o Node.
  pool.on('error', (error) =>
    console.error('[db] Idle connection failed.', {
      errorKind: errorMetadata(error).kind,
      ...databaseErrorMetadata(error),
    }),
  );
  return pool;
}

// Em desenvolvimento, o mesmo pool sobrevive às recargas do código.
const globalForDb = globalThis as unknown as { pgPool?: Pool };
const pool = globalForDb.pgPool ?? createPool();
if (process.env.NODE_ENV !== 'production') {
  globalForDb.pgPool = pool;
}

export const db = drizzle(pool, { schema });
