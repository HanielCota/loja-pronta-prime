import { readBlockData } from '@/lib/learning-block-data';
import inventory from '../../../data/ze-mauro/course.json';
import { pandaVideoId } from '@/features/sll/panda-video';
import { lessonPublicationIssue } from '@/features/admin/publication-rules';

export const ZE_COURSE_SLUG = 'ze-mauro';
export const ZE_COURSE_PATH = '/ze-mauro';
export const ZE_PENDING_DESCRIPTION = 'O vídeo desta aula estará disponível em breve.';
export type ZeCourseInventory = typeof inventory;
export type ZeLessonLink = { label: string; url: string };
type ZeInventoryLesson = ZeCourseInventory['stages'][number]['modules'][number]['lessons'][number];

export function zeLessonHref(
  lessonId: string,
  { fromCatalog = false, saved = false }: { fromCatalog?: boolean; saved?: boolean } = {},
) {
  const params = new URLSearchParams();

  if (fromCatalog) {
    params.set('origem', 'cursos');
  }

  if (saved) {
    params.set('resultado', 'saved');
  }

  const query = params.toString();
  return `${ZE_COURSE_PATH}/aula/${lessonId}${query ? `?${query}` : ''}`;
}

/** Only some lessons carry support links; the JSON type is a union, so read them in one place. */
export function zeLessonLinks(lesson: ZeInventoryLesson): ZeLessonLink[] {
  return 'links' in lesson && Array.isArray(lesson.links) ? lesson.links : [];
}

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

type CourseAnchorSource = { id: string; slug: string };

export function zeCourseStageAnchor(stage: CourseAnchorSource): string {
  return stage.slug === 'suporte' ? 'stage:' + stage.id : stage.slug;
}

/** Preserve existing fragments and qualify any module slug already used on the course page. */
export function zeCourseModuleAnchors(
  stages: readonly (CourseAnchorSource & { modules: readonly CourseAnchorSource[] })[],
): ReadonlyMap<string, string> {
  const used = new Set(['suporte', ...stages.map(zeCourseStageAnchor)]);
  const anchors = new Map<string, string>();

  for (const stage of stages) {
    for (const courseModule of stage.modules) {
      const anchor = used.has(courseModule.slug) ? 'module:' + courseModule.id : courseModule.slug;
      anchors.set(courseModule.id, anchor);
      used.add(anchor);
    }
  }

  return anchors;
}

export function zeLessonVideo(blocks: Array<{ kind: string; data: unknown }>) {
  for (const block of blocks) {
    const data = readBlockData(block.kind, block.data);
    if (data?.kind !== 'video') continue;
    if (data.provider === 'pandavideo' && data.videoId !== undefined) {
      const videoId = pandaVideoId(data.videoId);
      if (videoId) return { provider: 'pandavideo', videoId };
    }
  }
  return null;
}

export function validateZeCourse(content: ZeCourseInventory): void {
  if (content.slug !== ZE_COURSE_SLUG || !content.title.trim() || !content.stages.length)
    throw new Error('Invalid Zé Mauro course inventory.');
  const paths = new Set<string>();
  const register = (path: string, slug: string, title: string) => {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || !title.trim() || paths.has(path))
      throw new Error(`Invalid or duplicate course entry: ${path}`);
    paths.add(path);
  };
  for (const stage of content.stages) {
    register(stage.slug, stage.slug, stage.title);
    for (const group of stage.modules) {
      const path = `${stage.slug}/${group.slug}`;
      register(path, group.slug, group.title);
      for (const lesson of group.lessons) {
        register(`${path}/${lesson.slug}`, lesson.slug, lesson.title);
        if (lesson.videoId !== null && pandaVideoId(lesson.videoId) !== lesson.videoId)
          throw new Error(`Invalid Panda video: ${path}/${lesson.slug}`);
        const issue = lessonPublicationIssue(
          lesson.title,
          lesson.videoId ? null : ZE_PENDING_DESCRIPTION,
          lesson.videoId
            ? [{ kind: 'video', data: { provider: 'pandavideo', videoId: lesson.videoId } }]
            : [],
        );
        if (issue) throw new Error(`Unpublishable lesson: ${path}/${lesson.slug}`);
        for (const link of zeLessonLinks(lesson))
          if (!link.label.trim() || !isHttpsUrl(link.url))
            throw new Error(`Invalid lesson link: ${path}/${lesson.slug}`);
      }
    }
  }
}

export function initialZeCourse(): ZeCourseInventory {
  const content = structuredClone(inventory);
  validateZeCourse(content);
  return content;
}
