import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { learningContentImports, mentorshipLessons, mentorshipLives } from '@/server/db/schema';
import { prepareMentorshipContent } from '../mentorship-content';

const RELEASE = 'mentorship-ze-doc-2026-12-01';

/** Marca uma entrega como feita; devolve `false` se ela já tinha rodado antes. */
async function claimRelease(db: NodePgDatabase, key: string) {
  const [claimed] = await db
    .insert(learningContentImports)
    .values({ key })
    .onConflictDoNothing()
    .returning();
  return Boolean(claimed);
}

/**
 * Entrega única das aulas e gravações da mentoria (documento do Zé). Uma aula só é preenchida se
 * o espaço dela ainda está vazio (sem vídeo e sem materiais) e uma gravação só entra se o link dela
 * ainda não existe. Depois de aplicada, a entrega não roda de novo: o que o admin editar ou remover
 * continua como ele deixou. Gravações que chegaram depois têm a própria entrega única (`release`),
 * então cada deploy só traz as novas.
 */
export async function importMentorshipContent(pool: Pool, checkOnly = false) {
  const { lessons, recordings } = prepareMentorshipContent();
  const client = await pool.connect();
  const summary = { applied: false, lessons: 0, recordings: 0 };
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '30s'");
    await client.query('SELECT pg_advisory_xact_lock(748310073::bigint)');
    const db = drizzle(client);
    const firstDelivery = await claimRelease(db, RELEASE);
    if (firstDelivery) {
      for (const lesson of lessons) {
        const written = await db
          .insert(mentorshipLessons)
          .values(lesson)
          .onConflictDoUpdate({
            target: mentorshipLessons.slot,
            set: { title: lesson.title, videoUrl: lesson.videoUrl, materials: lesson.materials },
            setWhere: sql`${mentorshipLessons.videoUrl} = '' and ${mentorshipLessons.materials} = '[]'::jsonb`,
          })
          .returning({ slot: mentorshipLessons.slot });
        summary.lessons += written.length;
      }
    }
    for (const { release, ...recording } of recordings) {
      const due = release === null ? firstDelivery : await claimRelease(db, release);
      if (!due) continue;
      summary.applied = true;
      const [existing] = await db
        .select({ id: mentorshipLives.id })
        .from(mentorshipLives)
        .where(eq(mentorshipLives.recordingUrl, recording.recordingUrl))
        .limit(1);
      if (existing) continue;
      await db.insert(mentorshipLives).values(recording);
      summary.recordings++;
    }
    if (firstDelivery) summary.applied = true;
    await client.query(checkOnly ? 'ROLLBACK' : 'COMMIT');
    return summary;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
