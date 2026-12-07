import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { env } from '@/config/env';
import { errorMetadata } from '@/lib/error-metadata';
import { databaseErrorMetadata } from './error';
import * as schema from './schema';

function createPool(): Pool {
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    // Bound how long a request can wait for an unavailable database.
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    // Align database defaults and application timestamps on UTC for columns without a time zone.
    options: '-c timezone=UTC',
  });
  // Handle idle connection errors so the pool can replace the socket without crashing Node.
  pool.on('error', (error) =>
    console.error('[db] Idle connection failed.', {
      errorKind: errorMetadata(error).kind,
      ...databaseErrorMetadata(error),
    }),
  );
  return pool;
}

// Reuse the pool across development reloads.
const globalForDb = globalThis as unknown as { pgPool?: Pool };
const pool = globalForDb.pgPool ?? createPool();
if (process.env.NODE_ENV !== 'production') {
  globalForDb.pgPool = pool;
}

export const db = drizzle(pool, { schema });
