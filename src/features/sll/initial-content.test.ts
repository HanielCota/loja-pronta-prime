import { describe, expect, test } from 'bun:test';
import pandaCatalog from '../../../data/sll/panda-videos.json';
import { initialSllContent, validateInitialSllContent } from './initial-content';

describe('inventário inicial do SLL', () => {
  test('maps the 70 active videos to lessons across all three stages', () => {
    const content = initialSllContent();
    const actual = new Map(
      content.tracks.flatMap((track) =>
        track.stages.flatMap((stage) =>
          stage.modules.flatMap((module) =>
            module.lessons.map(
              (lesson) =>
                [
                  `${track.slug}/${stage.slug}/${module.slug}/${lesson.slug}`,
                  lesson.videoId,
                ] as const,
            ),
          ),
        ),
      ),
    );
    for (const section of pandaCatalog.sections)
      for (const group of section.groups)
        for (const lesson of group.lessons)
          expect(
            actual.get(
              `${group.project.trackSlug}/${group.project.stageSlug}/${group.project.moduleSlug}/${lesson.projectLessonSlug}`,
            ),
          ).toBe(lesson.videoId);
    const stages = content.tracks.find((track) => track.kind === 'method')!.stages;
    expect(stages.map((stage) => stage.slug)).toEqual(['etapa-1', 'etapa-2', 'etapa-3']);
    const actions = stages[1]!.modules.flatMap((module) => module.lessons);
    expect(actions.filter((lesson) => lesson.countsTowardProgress)).toHaveLength(6);
    expect(actions.filter((lesson) => lesson.relatedLessonSlug)).toHaveLength(12);
    expect(actual.size).toBe(83);
    expect(actual.has('metodo-sll/etapa-3/estrategias-de-visibilidade/teste-de-categoria')).toBe(
      false,
    );
  });

  test('links to the published calculator and uses the recorded featured course title', () => {
    const content = initialSllContent();
    expect(content.resources.find((item) => item.slug === 'sellbridge')?.destination).toBe(
      'https://sellbridge.com.br/',
    );
    expect(
      content.resources.find((item) => item.slug === 'calculadora-preco-shopee')?.destination,
    ).toBe('/sll/recursos/calculadora-shopee');
    expect(JSON.stringify(content)).not.toContain('storageKey');
    expect(
      content.tracks.filter((track) => track.featured).map(({ slug, title }) => ({ slug, title })),
    ).toEqual([{ slug: 'shopee-ads-completo', title: 'Shopee Ads Completo' }]);
  });

  test('recusa inventário incompleto, vídeo inválido ou referência quebrada antes de publicar', () => {
    const incomplete = initialSllContent();
    incomplete.tracks[0]!.stages[0]!.modules[0]!.lessons.pop();
    expect(() => validateInitialSllContent(incomplete)).toThrow();
    const invalidVideo = initialSllContent();
    invalidVideo.tracks[0]!.stages[0]!.modules[0]!.lessons[0]!.videoId = 'video-invalido';
    expect(() => validateInitialSllContent(invalidVideo)).toThrow();
    const invalidReference = initialSllContent();
    invalidReference.tracks[1]!.stages[1]!.modules[1]!.lessons[0]!.relatedLessonSlug = 'ausente';
    expect(() => validateInitialSllContent(invalidReference)).toThrow();
  });

  test('rejects an ambiguous reference and duplicate resource slugs before import', () => {
    const content = initialSllContent();
    const method = content.tracks.find((track) => track.kind === 'method')!;
    const action = method.stages[1]!.modules[1]!.lessons[0]!;
    method.stages[0]!.modules[0]!.lessons[0]!.slug = action.relatedLessonSlug!;
    expect(() => validateInitialSllContent(content)).toThrow(
      'Invalid or ambiguous lesson reference',
    );

    const duplicate = initialSllContent();
    duplicate.resources[1]!.slug = duplicate.resources[0]!.slug;
    expect(() => validateInitialSllContent(duplicate)).toThrow('8 distinct resources');
  });

  test.each([NaN, Infinity, 0, -1, 1.5, 32_768])('rejects a duration of %s', (duration) => {
    const content = initialSllContent();
    content.tracks[0]!.stages[0]!.modules[0]!.lessons[0]!.durationMinutes = duration;
    expect(() => validateInitialSllContent(content)).toThrow('Invalid lesson duration');
  });
});
