import { expect, test } from 'bun:test';
import {
  initialZeCourse,
  validateZeCourse,
  zeCourseModuleAnchors,
  zeCourseStageAnchor,
  zeLessonHref,
  zeLessonLinks,
  zeLessonVideo,
} from './course';

test('lesson links preserve the complementary catalog origin and saved status', () => {
  expect(zeLessonHref('lesson-id')).toBe('/ze-mauro/aula/lesson-id');
  expect(zeLessonHref('lesson-id', { saved: true })).toBe(
    '/ze-mauro/aula/lesson-id?resultado=saved',
  );
  expect(zeLessonHref('lesson-id', { fromCatalog: true, saved: true })).toBe(
    '/ze-mauro/aula/lesson-id?origem=cursos&resultado=saved',
  );
});

test('course anchors preserve legacy fragments and survive duplicate and reserved slugs', () => {
  const stages = [
    {
      id: 'first',
      slug: 'etapa-1',
      modules: [
        { id: 'original', slug: 'avisos' },
        { id: 'stage-collision', slug: 'etapa-1' },
      ],
    },
    {
      id: 'second',
      slug: 'suporte',
      modules: [
        { id: 'duplicate', slug: 'avisos' },
        { id: 'support-collision', slug: 'suporte' },
      ],
    },
  ];

  expect(stages.map(zeCourseStageAnchor)).toEqual(['etapa-1', 'stage:second']);
  expect([...zeCourseModuleAnchors(stages)]).toEqual([
    ['original', 'avisos'],
    ['stage-collision', 'module:stage-collision'],
    ['duplicate', 'module:duplicate'],
    ['support-collision', 'module:support-collision'],
  ]);
});

test('the supplied catalogs keep every recording and mark lessons without video', () => {
  const content = initialZeCourse();
  const lessons = content.stages.flatMap((stage) => stage.modules.flatMap((item) => item.lessons));
  expect(content.stages.map((stage) => stage.slug)).toEqual([
    'course',
    'tiktok-shop',
    'mercado-livre',
  ]);
  expect(lessons).toHaveLength(89);
  expect(new Set(lessons.flatMap((item) => (item.videoId ? [item.videoId] : []))).size).toBe(74);
  expect(lessons.filter((item) => item.videoId === null)).toHaveLength(15);
  expect(
    lessons.filter((item) => item.title.includes('Como postar da maneira certa')),
  ).toHaveLength(2);
});

test('unavailable videos cannot become playable through malformed or foreign providers', () => {
  const videoId = initialZeCourse().stages[0]!.modules[0]!.lessons[0]!.videoId!;
  expect(zeLessonVideo([])).toBeNull();
  expect(zeLessonVideo([{ kind: 'video', data: null }])).toBeNull();
  expect(zeLessonVideo([{ kind: 'video', data: { provider: 'other', videoId } }])).toBeNull();
  expect(
    zeLessonVideo([{ kind: 'video', data: { provider: 'pandavideo', videoId: 'invalid' } }]),
  ).toBeNull();
  expect(zeLessonVideo([{ kind: 'video', data: { provider: 'pandavideo', videoId } }])).toEqual({
    provider: 'pandavideo',
    videoId,
  });
});

test('validation rejects malformed videos and duplicate paths before importing', () => {
  const malformed = initialZeCourse();
  malformed.stages[0]!.modules[0]!.lessons[0]!.videoId = 'invalid';
  expect(() => validateZeCourse(malformed)).toThrow('Invalid Panda video');
  const duplicate = initialZeCourse();
  duplicate.stages.push(structuredClone(duplicate.stages[0]!));
  expect(() => validateZeCourse(duplicate)).toThrow('duplicate');
  expect(initialZeCourse().stages).toHaveLength(3);
});

test('lesson links must be labelled HTTPS addresses', () => {
  const content = initialZeCourse();
  const intro = content.stages[1]!.modules[0]!.lessons[0]!;
  expect(zeLessonLinks(intro).map((link) => link.label)).toEqual([
    'Upseller',
    'Cadastro de vendedor no TikTok Shop',
    'Certificado digital',
    'Criar MEI',
  ]);
  expect(zeLessonLinks(content.stages[0]!.modules[0]!.lessons[0]!)).toEqual([]);

  for (const url of ['http://example.com', 'https://user:pass@example.com', 'nota']) {
    const broken = structuredClone(content);
    Object.assign(broken.stages[1]!.modules[0]!.lessons[0]!, { links: [{ label: 'Link', url }] });
    expect(() => validateZeCourse(broken)).toThrow('Invalid lesson link');
  }
});
