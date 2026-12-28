import { describe, expect, test } from 'bun:test';
import { mentorshipRecordingDate } from './mentorship';
import { prepareMentorshipContent, type MentorshipSeed } from './mentorship-content';
import content from '../../../data/mentorship/content.json';

function broken(change: (seed: MentorshipSeed) => void) {
  const seed = structuredClone(content);
  change(seed);
  return () => prepareMentorshipContent(seed);
}

describe('mentorship content from the course document', () => {
  test('fills the six numbered lessons', () => {
    const { lessons, recordings } = prepareMentorshipContent();
    expect(lessons.map((lesson) => lesson.slot)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(lessons.every((lesson) => lesson.videoUrl.endsWith('&autoplay=false'))).toBe(true);
    expect(lessons[4]!.materials.map((item) => item.label)).toEqual([
      'Lista de fornecedores',
      'Senha da lista',
      'WhatsApp do suporte',
    ]);
    expect(recordings.map((item) => mentorshipRecordingDate.format(item.startsAt))).toEqual([
      'quarta-feira, 11 de novembro de 2026',
      'quarta-feira, 18 de novembro de 2026',
      'quarta-feira, 25 de novembro de 2026',
      'quarta-feira, 2 de dezembro de 2026',
      'quarta-feira, 9 de dezembro de 2026',
      'quarta-feira, 23 de dezembro de 2026',
    ]);
    expect(recordings.map((item) => item.release)).toEqual([
      null,
      null,
      null,
      'mentorship-recording-2026-12-02',
      'mentorship-recording-2026-12-09',
      'mentorship-recording-2026-12-23',
    ]);
  });

  test('rejects entries the admin form would refuse', () => {
    expect(broken((seed) => (seed.lessons[0]!.slot = 0))).toThrow('Invalid mentorship lesson');
    expect(broken((seed) => (seed.lessons[0]!.slot = 7))).toThrow('Invalid mentorship lesson');
    expect(broken((seed) => (seed.lessons[1]!.slot = 1))).toThrow('Invalid mentorship lesson');
    expect(broken((seed) => (seed.lessons[0]!.videoId = 'abc'))).toThrow();
    expect(
      broken((seed) => seed.lessons[1]!.materials.push({ label: 'Site', value: 'http://x.com' })),
    ).toThrow('Invalid mentorship lesson');
    expect(broken((seed) => (seed.recordings[0]!.date = '2026-02-30'))).toThrow(
      'Invalid mentorship recording',
    );
    expect(broken((seed) => ((seed.recordings[3] as { release?: string }).release = 'x'))).toThrow(
      'Invalid mentorship recording',
    );
  });
});
