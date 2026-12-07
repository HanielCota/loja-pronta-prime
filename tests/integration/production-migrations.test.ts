import { expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { importInitialSllContent } from '@/features/sll/server/import-initial-content';
import { importZeCourse } from '@/features/ze-mauro/server/import-course';
import { applyProductionMigrations } from '../../scripts/apply-production-migrations';

test('fresh production migrations and concurrent catalog imports are repeatable', async () => {
  const configured = new URL(process.env.DATABASE_URL ?? '');
  // Mesma regra do runner isolado: Postgres local ou o serviço descartável do GitHub Actions.
  const githubPostgresService =
    process.env.GITHUB_ACTIONS === 'true' && configured.hostname === 'postgres';
  if (
    !(['localhost', '127.0.0.1', '[::1]'].includes(configured.hostname) || githubPostgresService) ||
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

      const initialPri = { tracks: 5, lessons: 83, videos: 70, resources: 7 };
      const initialZe = { tracks: 1, lessons: 89, videos: 74, pending: 15 };
      expect(await importInitialSllContent(check, undefined, true)).toEqual(initialPri);
      expect(await importZeCourse(check, undefined, true)).toEqual(initialZe);
      expect((await check.query('select id from learning_tracks')).rows).toHaveLength(0);
      // A migração 0087 já cria o recurso da SellBridge; a prévia não pode criar mais nenhum.
      expect(
        (await check.query("select id from learning_resources where slug <> 'sellbridge'")).rows,
      ).toHaveLength(0);

      const pri = await Promise.all([
        importInitialSllContent(check),
        importInitialSllContent(check),
      ]);
      expect(pri.toSorted((a, b) => b.tracks - a.tracks)).toEqual([
        initialPri,
        { tracks: 0, lessons: 0, videos: 0, resources: 0 },
      ]);
      expect(await importZeCourse(check)).toEqual(initialZe);
      const { rows: links } = await check.query<{ source: string; target: string }>(`
        select module.slug as source, target.slug as target
        from learning_lessons source
        join learning_modules module on module.id = source.module_id
        join learning_lessons target on target.id = source.related_lesson_id
      `);
      expect(links).toHaveLength(12);
      expect(links).toContainEqual({ source: 'dia-4-oferta', target: 'desconto' });

      const { rows: catalogCounts } = await check.query(`
        select track.expert, count(distinct lesson.id)::int as lessons, count(video.id)::int as videos
        from learning_tracks track
        join learning_stages stage on stage.track_id = track.id
        join learning_modules module on module.stage_id = stage.id
        join learning_lessons lesson on lesson.module_id = module.id
        left join learning_content_blocks video on video.lesson_id = lesson.id and video.kind = 'video'
        group by track.expert order by track.expert
      `);
      expect(catalogCounts).toEqual([
        { expert: 'pri', lessons: 83, videos: 70 },
        { expert: 'ze', lessons: 89, videos: 74 },
      ]);

      const edited = await check.query<{ id: string }>(`
        update learning_lessons set title = 'Edited lesson', status = 'draft'
        where id = (select id from learning_lessons where slug = 'desconto' limit 1)
        returning id
      `);
      expect(edited.rows).toHaveLength(1);
      expect(await importInitialSllContent(check)).toEqual({
        tracks: 0,
        lessons: 0,
        videos: 0,
        resources: 0,
      });
      expect(await importZeCourse(check)).toEqual({ tracks: 0, lessons: 0, videos: 0, pending: 0 });
      const lesson = await check.query('select title, status from learning_lessons where id = $1', [
        edited.rows[0]!.id,
      ]);
      expect(lesson.rows).toEqual([{ title: 'Edited lesson', status: 'draft' }]);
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
