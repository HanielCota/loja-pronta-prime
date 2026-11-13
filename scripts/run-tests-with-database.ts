import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

// Each run starts with an empty catalog and no accounts in a disposable database.
const mode = process.argv[2];
if (mode !== 'e2e' && mode !== 'integration') {
  throw new Error('Choose e2e or integration.');
}

const databaseUrl = new URL(process.env.DATABASE_URL ?? '');
const localDatabase = ['localhost', '127.0.0.1', '[::1]'].includes(databaseUrl.hostname);
// No job containerizado, o Postgres descartável fica no serviço da mesma rede do GitHub.
const githubPostgresService =
  process.env.GITHUB_ACTIONS === 'true' &&
  databaseUrl.hostname === 'postgres' &&
  databaseUrl.username === 'ci' &&
  databaseUrl.pathname === '/ci';

if (!localDatabase && !githubPostgresService) {
  throw new Error('Isolated tests require the local Postgres or the GitHub Actions test service.');
}

const databaseName = `loja_pronta_test_${randomBytes(8).toString('hex')}`;
const admin = new Pool({ connectionString: databaseUrl.toString() });
let created = false;
let child: ReturnType<typeof Bun.spawn> | undefined;
const stop = () => child?.kill('SIGINT');
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
let exitCode = 1;
try {
  // The identifier consists of a fixed prefix and random hexadecimal digits.
  await admin.query(`create database "${databaseName}"`);
  created = true;
  databaseUrl.pathname = `/${databaseName}`;
  const pool = new Pool({ connectionString: databaseUrl.toString() });
  try {
    await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
  } finally {
    await pool.end();
  }

  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Could not reserve a test port.');
  }

  const port = address.port;
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  const baseURL = `http://127.0.0.1:${port}`;
  child = Bun.spawn(
    mode === 'e2e'
      ? ['node', 'node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(3)]
      : // Isolate modules so one test file cannot reuse another file's closed pool.
        [process.execPath, 'test', '--isolate', 'tests/integration', ...process.argv.slice(3)],
    {
      stdin: 'inherit',
      stdout: 'inherit',
      stderr: 'inherit',
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl.toString(),
        ...(githubPostgresService ? { E2E_ALLOW_DB: '1' } : {}),
        E2E_BASE_URL: baseURL,
        BETTER_AUTH_URL: baseURL,
        PORT: String(port),
        // Simulate a trusted proxy to exercise per-IP limits with distinct addresses.
        TRUSTED_PROXY_HOPS: '1',
        // Fixture addresses are synthetic. Keep email delivery disabled even if configured locally.
        EMAIL_DELIVERY: 'log',
      },
    },
  );
  exitCode = await child.exited;
} finally {
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
  try {
    if (created) {
      await admin.query(`drop database "${databaseName}" with (force)`);
    }
  } finally {
    await admin.end();
  }
}
process.exitCode = exitCode;
