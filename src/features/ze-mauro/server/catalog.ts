import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { DATABASE_CACHE_SCOPE } from '@/server/cache-context';
import { SLL_CONTENT_SECONDS, SLL_CONTENT_TAG } from '@/features/sll/server/content-cache';
import { isProgressId } from '@/features/sll/progress-rules';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import {
  readProductAccess,
  requireProduct,
  requireStudent,
} from '@/features/products/server/access';
import { hasAdminRole } from '@/features/admin/access';
import { getStudentExperience } from '@/features/sll/server/experience';
import { isZeComplementaryPlatform } from '@/features/sll/course-platform';
import { db } from '@/server/db';
import {
  learningTracks,
  learningStages,
  learningModules,
  learningLessons,
  learningContentBlocks,
  learningLessonProgress,
} from '@/server/db/schema';
import {
  ZE_COURSE_PATH,
  ZE_COURSE_SLUG,
  zeCourseModuleAnchors,
  zeCourseStageAnchor,
  zeLessonVideo,
} from '../course';

const cacheOptions = { revalidate: SLL_CONTENT_SECONDS, tags: [SLL_CONTENT_TAG] };

// Shared cache contains only published navigation and video availability, never account data.
const readPublishedCourse = unstable_cache(
  async () => {
    return db.query.learningTracks.findFirst({
      where: and(
        eq(learningTracks.slug, ZE_COURSE_SLUG),
        eq(learningTracks.expert, 'ze'),
        eq(learningTracks.status, 'published'),
        isNull(learningTracks.archivedAt),
      ),
      with: {
        stages: {
          where: and(eq(learningStages.status, 'published'), isNull(learningStages.archivedAt)),
          orderBy: [asc(learningStages.position), asc(learningStages.id)],
          with: {
            modules: {
              where: and(
                eq(learningModules.status, 'published'),
                isNull(learningModules.archivedAt),
              ),
              orderBy: [asc(learningModules.position), asc(learningModules.id)],
              with: {
                lessons: {
                  where: and(
                    eq(learningLessons.status, 'published'),
                    isNull(learningLessons.archivedAt),
                  ),
                  orderBy: [asc(learningLessons.position), asc(learningLessons.id)],
                  with: {
                    blocks: {
                      columns: { kind: true, data: true },
                      where: eq(learningContentBlocks.kind, 'video'),
                      orderBy: [asc(learningContentBlocks.position), asc(learningContentBlocks.id)],
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
  },
  ['ze-published-course', DATABASE_CACHE_SCOPE],
  cacheOptions,
);

const readLessonBlocks = unstable_cache(
  async (lessonId: string) =>
    db.query.learningContentBlocks.findMany({
      columns: { id: true, kind: true, data: true },
      where: eq(learningContentBlocks.lessonId, lessonId),
      orderBy: [asc(learningContentBlocks.position), asc(learningContentBlocks.id)],
    }),
  ['ze-published-lesson-blocks', DATABASE_CACHE_SCOPE],
  cacheOptions,
);

async function readCompletedLessons(userId: string, lessonIds: string[], preview: boolean) {
  if (preview || lessonIds.length === 0) {
    return new Set<string>();
  }

  const progress = await db
    .select({
      lessonId: learningLessonProgress.lessonId,
      completedAt: learningLessonProgress.completedAt,
    })
    .from(learningLessonProgress)
    .where(
      and(
        eq(learningLessonProgress.userId, userId),
        inArray(learningLessonProgress.lessonId, lessonIds),
      ),
    );

  return new Set(progress.filter((item) => item.completedAt).map((item) => item.lessonId));
}

const readZeCourse = cache(async (userId: string, preview: boolean) => {
  const published = await readPublishedCourse();
  const anchors = zeCourseModuleAnchors(published?.stages ?? []);
  const course = published && {
    ...published,
    stages: published.stages.map((stage) => ({
      ...stage,
      anchor: zeCourseStageAnchor(stage),
      modules: stage.modules.map((module) => ({
        ...module,
        anchor: anchors.get(module.id) ?? module.slug,
      })),
    })),
  };
  const lessons =
    course?.stages.flatMap((stage) => stage.modules.flatMap((module) => module.lessons)) ?? [];
  const lessonIds = lessons.map((lesson) => lesson.id);
  const completed = await readCompletedLessons(userId, lessonIds, preview);
  return {
    course,
    playableLessons: lessons.filter(
      (lesson) => lesson.countsTowardProgress && zeLessonVideo(lesson.blocks),
    ),
    completed,
  };
});

/** Authorization and private progress are resolved separately from the content hierarchy. */
export const getZeCourse = cache(async (path: string = ZE_COURSE_PATH) => {
  const account = await requireStudent(path);
  const preview = hasAdminRole(account.session.user.role);
  // Administrators already manage this content; previewing it must not grant student access.
  const student = preview ? account : await requireProduct('sll', path, 'ze');
  const [data, experience] = await Promise.all([
    readZeCourse(student.session.user.id, preview),
    getStudentExperience(student.session.user.id),
  ]);
  return {
    ...student,
    ...data,
    preview,
    hasPri: student.products.includes('sll') && experience.allowed.includes('pri'),
  };
});

export async function getZeCourseForShortcut() {
  const account = await readProductAccess('sll', 'ze');
  return account ? readZeCourse(account.session.user.id, false) : null;
}

export async function getZeComplementaryCatalog(platform: string | undefined) {
  const account = await readProductAccess('sll');
  const preview = hasAdminRole(account?.session.user.role);
  const hasAccess = account && (preview || (await readProductAccess('sll', 'ze')));
  const course = hasAccess ? await readPublishedCourse() : undefined;
  const stages = (course?.stages ?? []).filter(
    ({ slug, modules }) =>
      isZeComplementaryPlatform(slug) &&
      modules.some((module) => module.lessons.some((lesson) => zeLessonVideo(lesson.blocks))),
  );
  const stage = stages.find(({ slug }) => slug === platform);
  const completed =
    account && stage
      ? await readCompletedLessons(
          account.session.user.id,
          stage.modules.flatMap((module) => module.lessons.map((lesson) => lesson.id)),
          preview,
        )
      : new Set<string>();

  return { platforms: stages.map(({ slug }) => slug), stage, completed };
}

/** Verify current access and published ancestry before loading one lesson's full content. */
export async function getZeLesson(lessonId: string) {
  const data = await getZeCourse(`/ze-mauro/aula/${lessonId}`);
  const published = isProgressId(lessonId)
    ? data.course?.stages
        .flatMap((stage) => stage.modules.flatMap((module) => module.lessons))
        .find((lesson) => lesson.id === lessonId)
    : undefined;
  const lesson = published ? { ...published, blocks: await readLessonBlocks(lessonId) } : null;
  return { ...data, lesson };
}
