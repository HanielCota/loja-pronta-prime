import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { learningResources, learningTracks } from '@/server/db/schema';
import {
  initialSllContent,
  validateInitialSllContent,
  type InitialSllContent,
} from '../initial-content';
import { sllLibrarySourceNumber } from '../source-numbers';
import { insertCatalogRows, type CatalogRows } from './import-catalog-rows';

/** Install missing tracks and resources while preserving existing content and progress. */
export async function importInitialSllContent(
  pool: Pool,
  content: InitialSllContent = initialSllContent(),
  checkOnly = false,
) {
  validateInitialSllContent(content);
  const client = await pool.connect();
  const summary = { tracks: 0, lessons: 0, videos: 0, resources: 0 };
  let discard = false;
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '30s'");
    // Retain the release lock for compatibility with an overlapping older deploy.
    await client.query('SELECT pg_advisory_xact_lock(748310071::bigint)');
    await client.query(
      "select pg_advisory_xact_lock(hashtextextended('learning-collection:track:root', 0))",
    );
    await client.query(
      "select pg_advisory_xact_lock(hashtextextended('learning-collection:resource:root', 0))",
    );
    const db = drizzle(client);
    for (const track of content.tracks) {
      const [created] = await db
        .insert(learningTracks)
        .values({
          kind: track.kind,
          slug: track.slug,
          title: track.title,
          description: track.description,
          position: track.position,
          featured: track.featured,
          status: 'published',
        })
        .onConflictDoNothing()
        .returning({ id: learningTracks.id });
      // Existing drafts and archived tracks reflect administrator decisions.
      if (!created) {
        continue;
      }

      const rows: CatalogRows = { stages: [], modules: [], lessons: [], videos: [] };
      const lessonsBySlug = new Map<string, string[]>();
      const references: Array<{ row: CatalogRows['lessons'][number]; target: string }> = [];
      for (const [stagePosition, stage] of track.stages.entries()) {
        const stageId = randomUUID();
        rows.stages.push({
          id: stageId,
          trackId: created.id,
          slug: stage.slug,
          title: stage.title,
          description: stage.description,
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
            description: module.description,
            position: modulePosition,
            status: 'published',
          });
          for (const [position, lesson] of module.lessons.entries()) {
            const lessonId = randomUUID();
            const row: CatalogRows['lessons'][number] = {
              id: lessonId,
              moduleId,
              slug: lesson.slug,
              title: lesson.title,
              description: lesson.description,
              sourceNumber: stage.slug === 'etapa-3' ? sllLibrarySourceNumber(lesson.slug) : null,
              durationMinutes: lesson.durationMinutes,
              countsTowardProgress: lesson.countsTowardProgress,
              position,
              status: 'published',
            };
            rows.lessons.push(row);
            const ids = lessonsBySlug.get(lesson.slug);
            if (ids) {
              ids.push(lessonId);
            } else {
              lessonsBySlug.set(lesson.slug, [lessonId]);
            }

            if (lesson.relatedLessonSlug) {
              references.push({ row, target: lesson.relatedLessonSlug });
            }

            if (lesson.videoId) {
              rows.videos.push({
                lessonId,
                kind: 'video',
                data: { provider: 'pandavideo', videoId: lesson.videoId },
                position: 0,
              });
            }
          }
        }
      }
      for (const { row, target } of references) {
        const relatedLessonId = lessonsBySlug.get(target)?.find((id) => id !== row.id);
        if (!relatedLessonId) {
          throw new Error('The referenced lesson was not imported.');
        }

        row.relatedLessonId = relatedLessonId;
      }

      await insertCatalogRows(db, rows);
      summary.tracks++;
      summary.lessons += rows.lessons.length;
      summary.videos += rows.videos.length;
    }

    if (content.resources.length > 0) {
      const created = await db
        .insert(learningResources)
        .values(
          content.resources.map((resource) => ({ ...resource, status: 'published' as const })),
        )
        .onConflictDoNothing()
        .returning({ id: learningResources.id });
      summary.resources = created.length;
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
