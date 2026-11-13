'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireProductAction } from '@/features/products/server/access';
import { isProgressId } from '@/features/sll/progress-rules';
import { db } from '@/server/db';
import {
  learningContentBlocks,
  learningLessonProgress,
  learningLessons,
  learningModules,
  learningStages,
  learningTrackProgress,
  learningTracks,
} from '@/server/db/schema';
import { currentProgressAccount } from '@/features/sll/server/progress-access';
import { getStudentExperience } from '@/features/sll/server/experience';
import { hasAdminRole } from '@/features/admin/access';
import { ZE_COURSE_SLUG, zeLessonHref, zeLessonVideo } from '../course';

export async function setZeLessonCompletion(form: FormData): Promise<void> {
  return runAsStudent('setZeLessonCompletion', async () => {
    const { userId, session } = await requireProductAction('sll', 'ze');
    const rawId = form.get('lessonId');
    const completed = form.get('completed');
    if (!isProgressId(rawId) || (completed !== 'true' && completed !== 'false')) {
      redirect('/ze-mauro?resultado=invalid');
    }

    const lessonId = rawId.toLowerCase();
    const result = await db.transaction(async (tx) => {
      const account = await currentProgressAccount(
        tx,
        { userId, sessionId: session.session.id },
        'ze',
      );
      if (!account) {
        return 'invalid';
      }

      if (hasAdminRole(account.role)) {
        return 'preview';
      }

      const [lesson] = await tx
        .select({ trackId: learningTracks.id })
        .from(learningLessons)
        .innerJoin(learningModules, eq(learningModules.id, learningLessons.moduleId))
        .innerJoin(learningStages, eq(learningStages.id, learningModules.stageId))
        .innerJoin(learningTracks, eq(learningTracks.id, learningStages.trackId))
        .where(
          and(
            eq(learningLessons.id, lessonId),
            eq(learningTracks.slug, ZE_COURSE_SLUG),
            eq(learningTracks.expert, 'ze'),
            eq(learningTracks.status, 'published'),
            eq(learningStages.status, 'published'),
            eq(learningModules.status, 'published'),
            eq(learningLessons.status, 'published'),
            isNull(learningTracks.archivedAt),
            isNull(learningStages.archivedAt),
            isNull(learningModules.archivedAt),
            isNull(learningLessons.archivedAt),
          ),
        )
        .for('share');
      if (!lesson) {
        return 'invalid';
      }

      const blocks = await tx
        .select({ kind: learningContentBlocks.kind, data: learningContentBlocks.data })
        .from(learningContentBlocks)
        .where(
          and(
            eq(learningContentBlocks.lessonId, lessonId),
            eq(learningContentBlocks.kind, 'video'),
          ),
        )
        .orderBy(asc(learningContentBlocks.position), asc(learningContentBlocks.id));
      if (!zeLessonVideo(blocks)) {
        return 'invalid';
      }

      const now = new Date();
      if (completed === 'true') {
        await tx
          .insert(learningLessonProgress)
          .values({ userId, lessonId, completedAt: now, lastViewedAt: now })
          .onConflictDoUpdate({
            target: [learningLessonProgress.userId, learningLessonProgress.lessonId],
            set: {
              completedAt: sql`coalesce(${learningLessonProgress.completedAt}, excluded.completed_at)`,
              lastViewedAt: now,
              updatedAt: now,
            },
          });
      } else {
        await tx
          .update(learningLessonProgress)
          .set({ completedAt: null, updatedAt: now })
          .where(
            and(
              eq(learningLessonProgress.userId, userId),
              eq(learningLessonProgress.lessonId, lessonId),
            ),
          );
      }
      await tx
        .insert(learningTrackProgress)
        .values({ userId, trackId: lesson.trackId, currentLessonId: lessonId, lastAccessedAt: now })
        .onConflictDoUpdate({
          target: [learningTrackProgress.userId, learningTrackProgress.trackId],
          set: { currentLessonId: lessonId, lastAccessedAt: now, updatedAt: now },
        });
      return 'saved';
    });
    if (result === 'preview') {
      redirect('/ze-mauro');
    }

    if (result === 'invalid') {
      redirect('/ze-mauro?resultado=invalid');
    }

    // Completion is private; keep the shared published catalog cached for other students.
    refresh();
    // Quem tem os dois cursos volta pelo catálogo de cursos; o resto, pelo curso do Zé.
    const hasPri = (await getStudentExperience(userId)).allowed.includes('pri');
    redirect(
      zeLessonHref(lessonId, {
        saved: true,
        fromCatalog: hasPri && form.get('origem') === 'cursos',
      }),
    );
  });
}
