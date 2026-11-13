import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { insertCatalogRows, type CatalogRows } from '@/features/sll/server/import-catalog-rows';
import { learningStages, learningTracks } from '@/server/db/schema';
import {
  initialZeCourse,
  validateZeCourse,
  ZE_PENDING_DESCRIPTION,
  zeLessonLinks,
  type ZeCourseInventory,
} from '../course';

/**
 * Create the course once, then add only stages whose slug the course has never had (archived
 * stages count). Existing stages, administrator edits and student progress are never touched.
 */
export async function importZeCourse(
  pool: Pool,
  content: ZeCourseInventory = initialZeCourse(),
  checkOnly = false,
) {
  validateZeCourse(content);
  const client = await pool.connect();
  const summary = { tracks: 0, lessons: 0, videos: 0, pending: 0 };
  let discard = false;
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '30s'");
    await client.query('SELECT pg_advisory_xact_lock(748310072::bigint)');
    await client.query(
      "select pg_advisory_xact_lock(hashtextextended('learning-collection:track:root', 0))",
    );
    const db = drizzle(client);
    const [created] = await db
      .insert(learningTracks)
      .values({
        slug: content.slug,
        title: content.title,
        expert: 'ze',
        kind: 'complementary_course',
        description: 'Aprenda a preparar sua loja e vender na Shopee com o Zé Mauro.',
        status: 'published',
        position: 10,
      })
      .onConflictDoNothing()
      .returning({ id: learningTracks.id });
    if (created) summary.tracks++;
    const [track] = created
      ? [created]
      : await db
          .select({ id: learningTracks.id })
          .from(learningTracks)
          .where(and(eq(learningTracks.slug, content.slug), eq(learningTracks.expert, 'ze')));
    if (track) {
      const existing = new Set(
        (
          await db
            .select({ slug: learningStages.slug })
            .from(learningStages)
            .where(eq(learningStages.trackId, track.id))
        ).map((stage) => stage.slug),
      );
      // Monta tudo antes e grava por nível: menos idas ao banco com as travas do catálogo.
      const rows: CatalogRows = { stages: [], modules: [], lessons: [], videos: [] };
      for (const [stagePosition, stage] of content.stages.entries()) {
        if (existing.has(stage.slug)) continue;
        const stageId = randomUUID();
        rows.stages.push({
          id: stageId,
          trackId: track.id,
          slug: stage.slug,
          title: stage.title,
          position: stagePosition,
          status: 'published',
        });
        for (const [modulePosition, module] of stage.modules.entries()) {
          const moduleId = randomUUID();
          rows.modules.push({
            id: moduleId,
            stageId,
            slug: module.slug,
            title: module.title,
            position: modulePosition,
            status: 'published',
          });
          for (const [position, lesson] of module.lessons.entries()) {
            const lessonId = randomUUID();
            rows.lessons.push({
              id: lessonId,
              moduleId,
              slug: lesson.slug,
              title: lesson.title,
              description: lesson.videoId ? null : ZE_PENDING_DESCRIPTION,
              position,
              countsTowardProgress: true,
              status: 'published',
            });
            summary.lessons++;
            if (lesson.videoId) {
              rows.videos.push({
                lessonId,
                kind: 'video',
                position: 0,
                data: { provider: 'pandavideo', videoId: lesson.videoId },
              });
              summary.videos++;
            } else summary.pending++;
            for (const [index, link] of zeLessonLinks(lesson).entries()) {
              rows.videos.push({
                lessonId,
                kind: 'link',
                position: index + 1,
                data: { url: link.url, label: link.label },
              });
            }
          }
        }
      }

      await insertCatalogRows(db, rows);
    }
    await client.query(checkOnly ? 'ROLLBACK' : 'COMMIT');
    return summary;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }

    throw error;
  } finally {
    client.release(discard);
  }
}
