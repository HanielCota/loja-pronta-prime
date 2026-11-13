import { expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { applyProductionMigrations } from '../../scripts/apply-production-migrations';

test('two production migrators apply every migration once on a fresh database', async () => {
  const configured = new URL(process.env.DATABASE_URL ?? '');
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(configured.hostname) ||
    !configured.pathname.startsWith('/loja_pronta_test_')
  ) {
    throw new Error('Use the isolated PostgreSQL integration runner.');
  }

  const name = `loja_migration_test_${randomBytes(8).toString('hex')}`;
  const admin = new Pool({ connectionString: configured.toString() });
  const fresh = new URL(configured);
  fresh.pathname = `/${name}`;
  let created = false;
  try {
    await admin.query(`create database "${name}"`);
    created = true;
    const attempts = await Promise.allSettled([
      applyProductionMigrations(fresh.toString(), './drizzle'),
      applyProductionMigrations(fresh.toString(), './drizzle'),
    ]);
    expect(attempts).toEqual([
      { status: 'fulfilled', value: undefined },
      { status: 'fulfilled', value: undefined },
    ]);
    const check = new Pool({ connectionString: fresh.toString() });
    try {
      const history = await check.query(
        'select created_at, count(*)::int as count from drizzle.__drizzle_migrations group by created_at',
      );
      const journal = (await Bun.file('drizzle/meta/_journal.json').json()) as {
        entries: unknown[];
      };
      expect(history.rows).toHaveLength(journal.entries.length);
      expect(history.rows.every((row) => row.count === 1)).toBe(true);
    } finally {
      await check.end();
    }
  } finally {
    try {
      if (created) {
        await admin.query(`drop database "${name}" with (force)`);
      }
    } finally {
      await admin.end();
    }
  }
}, 30_000);
