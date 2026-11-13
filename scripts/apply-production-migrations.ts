import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';

/** Serialize the migrator's history read and all pending DDL on one PostgreSQL session. */
export async function applyProductionMigrations(
  connectionString: string,
  migrationsFolder: string,
) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 10_000 });
  client.on('error', (error) => {
    console.error('[migration] PostgreSQL session failed.', { errorKind: error.name });
  });

  try {
    await client.connect();
    await client.query("set lock_timeout = '30s'");
    await client.query('select pg_advisory_lock(hashtextextended($1, 0))', [
      'production-schema-migrations',
    ]);
    await client.query('reset lock_timeout');
    await migrate(drizzle(client), { migrationsFolder });
  } finally {
    // Closing the session releases the lock, including when a migration fails.
    await client.end().catch((error: unknown) => {
      console.error('[migration] Could not close PostgreSQL session.', {
        errorKind: error instanceof Error ? error.name : typeof error,
      });
    });
  }
}
