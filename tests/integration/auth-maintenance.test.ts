import { afterAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { pruneExpiredAuthRows } from '@/features/auth/server/maintenance';
import { db } from '@/server/db';

afterAll(() => db.$client.end());

test('authentication cleanup skips locked rows and deletes at most one oldest batch per table', async () => {
  const id = randomUUID();
  const prefix = `cleanup-${id}-`;
  const blocker = await db.$client.connect();
  try {
    await db.$client.query('insert into "user" (id, name, email) values ($1, $2, $3)', [
      id,
      'Cleanup fixture',
      `${id}@example.invalid`,
    ]);
    for (const table of ['session', 'verification']) {
      const columns =
        table === 'session'
          ? 'id, token, user_id, expires_at, updated_at'
          : 'id, identifier, value, expires_at, updated_at';
      await db.$client.query(
        `insert into ${table} (${columns})
          select $1 || i, $1 || i, $2,
            (statement_timestamp() at time zone 'UTC') - interval '8 days' + i * interval '1 second',
            statement_timestamp() at time zone 'UTC'
          from generate_series(0, 5001) i
          union all
          select $1 || 'recent', $1 || 'recent', $2,
            (statement_timestamp() at time zone 'UTC') - interval '6 days',
            statement_timestamp() at time zone 'UTC'`,
        [prefix, id],
      );
    }

    await blocker.query('begin');
    await blocker.query('select id from session where id = $1 for update', [`${prefix}0`]);
    await blocker.query('select id from verification where id = $1 for update', [`${prefix}0`]);
    await pruneExpiredAuthRows();

    for (const table of ['session', 'verification']) {
      const { rows } = await db.$client.query<{ id: string }>(
        `select id from ${table} where id like $1 order by id`,
        [`${prefix}%`],
      );
      expect(rows.map((row) => row.id)).toEqual([`${prefix}0`, `${prefix}5001`, `${prefix}recent`]);
    }

    await blocker.query('rollback');
    await Promise.all([pruneExpiredAuthRows(), pruneExpiredAuthRows()]);
    for (const table of ['session', 'verification']) {
      const { rows } = await db.$client.query<{ id: string }>(
        `select id from ${table} where id like $1`,
        [`${prefix}%`],
      );
      expect(rows).toEqual([{ id: `${prefix}recent` }]);
    }
  } finally {
    await blocker.query('rollback');
    blocker.release();
    await db.$client.query('delete from verification where id like $1', [`${prefix}%`]);
    await db.$client.query('delete from "user" where id = $1', [id]);
  }
}, 15_000);
