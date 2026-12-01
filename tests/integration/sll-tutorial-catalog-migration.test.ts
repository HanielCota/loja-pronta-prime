import { afterAll, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
afterAll(() => pool.end());

test('the tutorial catalog migration updates only an unmodified published course', async () => {
  const migration = await readFile('drizzle/0091_restore-sll-tutorial-catalog.sql', 'utf8');
  const connection = await pool.connect();
  const previousTitle = 'Shopee ADS — Do Zero';

  try {
    await connection.query('begin');
    const { rows } = await connection.query<{ id: string }>(
      `insert into learning_tracks (kind, slug, title, status)
       values ('complementary_course', 'shopee-ads-completo', $1, 'draft')
       returning id`,
      [previousTitle],
    );
    const id = rows[0]!.id;
    const readTitle = async () => {
      const { rows: titles } = await connection.query<{ title: string }>(
        'select title from learning_tracks where id = $1',
        [id],
      );
      return titles[0]?.title;
    };

    await connection.query(migration);
    expect(await readTitle()).toBe(previousTitle);

    await connection.query("update learning_tracks set status = 'published' where id = $1", [id]);
    for (const table of ['learning_node_drafts', 'learning_node_history']) {
      await connection.query(
        `insert into ${table} (kind, node_id, data) values ('track', $1, '{"title":"Editorial title"}')`,
        [id],
      );
      await connection.query(migration);
      expect(await readTitle()).toBe(previousTitle);
      await connection.query(`delete from ${table} where kind = 'track' and node_id = $1`, [id]);
    }

    await connection.query(migration);
    await connection.query(migration);
    expect(await readTitle()).toBe('Shopee Ads Completo');
  } finally {
    await connection.query('rollback');
    connection.release();
  }
});
