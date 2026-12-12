import { afterAll, expect, test } from 'bun:test';
import { eq, inArray } from 'drizzle-orm';
import { importMentorshipContent } from '@/features/sll/server/import-mentorship';
import { prepareMentorshipContent } from '@/features/sll/mentorship-content';
import { db } from '@/server/db';
import { learningContentImports, mentorshipLessons, mentorshipLives } from '@/server/db/schema';

const { recordings } = prepareMentorshipContent();
const RELEASES = [
  'mentorship-ze-doc-2026-12-01',
  ...recordings.flatMap((item) => (item.release ? [item.release] : [])),
];
const recordingUrls = recordings.map((item) => item.recordingUrl);

async function cleanUp() {
  await db.delete(learningContentImports).where(inArray(learningContentImports.key, RELEASES));
  await db.delete(mentorshipLessons);
  await db.delete(mentorshipLives).where(inArray(mentorshipLives.recordingUrl, recordingUrls));
}

afterAll(async () => {
  await cleanUp();
  await db.$client.end();
});

test('mentorship delivery fills empty slots once and never overwrites or restores admin work', async () => {
  await cleanUp();
  // Slot 2 already edited by an administrator; slot 3 only has its default placeholder title.
  await db.insert(mentorshipLessons).values([
    { slot: 2, title: 'Aula editada', videoUrl: 'https://www.youtube.com/watch?v=abcdefghijk' },
    { slot: 3, title: 'Aula 3', videoUrl: '' },
  ]);

  expect(await importMentorshipContent(db.$client, true)).toEqual({
    applied: true,
    lessons: 5,
    recordings: recordings.length,
  });
  expect(await db.select().from(mentorshipLessons)).toHaveLength(2);

  expect(await importMentorshipContent(db.$client)).toEqual({
    applied: true,
    lessons: 5,
    recordings: recordings.length,
  });
  const lessons = await db.select().from(mentorshipLessons);
  expect(lessons.map((lesson) => lesson.slot).toSorted()).toEqual([1, 2, 3, 4, 5, 6]);
  expect(lessons.find((lesson) => lesson.slot === 2)!.title).toBe('Aula editada');
  expect(lessons.find((lesson) => lesson.slot === 3)!.materials).toHaveLength(2);

  // A recording the administrator removed stays removed on the next deploy.
  await db.delete(mentorshipLives).where(eq(mentorshipLives.recordingUrl, recordingUrls[0]!));
  expect(await importMentorshipContent(db.$client)).toEqual({
    applied: false,
    lessons: 0,
    recordings: 0,
  });
  expect(
    await db
      .select()
      .from(mentorshipLives)
      .where(inArray(mentorshipLives.recordingUrl, recordingUrls)),
  ).toHaveLength(recordings.length - 1);
});

test('a recording added after the first delivery arrives once on the next deploy', async () => {
  await cleanUp();
  const later = RELEASES.slice(1);
  // The first delivery already ran before these recordings were added to the course document.
  await db.insert(learningContentImports).values({ key: RELEASES[0]! });
  expect(await importMentorshipContent(db.$client)).toEqual({
    applied: true,
    lessons: 0,
    recordings: later.length,
  });
  const added = recordings.filter((item) => item.release && later.includes(item.release));
  await db.delete(mentorshipLives).where(
    inArray(
      mentorshipLives.recordingUrl,
      added.map((item) => item.recordingUrl),
    ),
  );
  expect(await importMentorshipContent(db.$client)).toEqual({
    applied: false,
    lessons: 0,
    recordings: 0,
  });
  expect(
    await db
      .select()
      .from(mentorshipLives)
      .where(inArray(mentorshipLives.recordingUrl, recordingUrls)),
  ).toHaveLength(0);
});
