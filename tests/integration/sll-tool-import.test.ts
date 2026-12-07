import { afterAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@/server/db';
import * as s from '@/server/db/schema';
import { importSllTools } from '@/features/sll/tools/server/import-tools';
import { ensureInitialAssistantPlaybooks } from '@/features/assistant/server/initial-playbooks';

const trackIds: string[] = [];
const resourceSlugs = [
  'mentora-pri',
  'artista-de-loja',
  'calculadora-preco-shopee',
  'simulador-descontos',
  'calculadora-anuncios',
  'materiais-sll',
];
const resourceIds: string[] = [];

afterAll(async () => {
  await db.delete(s.assistantPlaybooks);
  await db.delete(s.learningNodeDrafts).where(inArray(s.learningNodeDrafts.nodeId, resourceIds));
  await db.delete(s.learningNodeHistory).where(inArray(s.learningNodeHistory.nodeId, resourceIds));
  await db.delete(s.learningResources).where(inArray(s.learningResources.slug, resourceSlugs));
  await db
    .delete(s.learningContentImports)
    .where(eq(s.learningContentImports.key, 'sll-tools-2026-10-07'));
  await db.delete(s.learningTracks).where(inArray(s.learningTracks.id, trackIds));
  await db.$client.end();
});

async function seedLesson(expert: 'pri' | 'ze', slug: string, position: number, archived = false) {
  const [track] = await db
    .insert(s.learningTracks)
    .values({
      kind: 'complementary_course',
      slug: randomUUID(),
      title: 'Fixture',
      expert,
      status: 'published',
      position,
      archivedAt: archived ? new Date() : null,
    })
    .returning({ id: s.learningTracks.id });
  trackIds.push(track!.id);
  const [stage] = await db
    .insert(s.learningStages)
    .values({
      trackId: track!.id,
      slug: 'stage',
      title: 'Fixture',
      status: 'published',
    })
    .returning({ id: s.learningStages.id });
  const [module] = await db
    .insert(s.learningModules)
    .values({
      stageId: stage!.id,
      slug: 'module',
      title: 'Fixture',
      status: 'published',
    })
    .returning({ id: s.learningModules.id });
  const [lesson] = await db
    .insert(s.learningLessons)
    .values({
      moduleId: module!.id,
      slug,
      title: 'Fixture',
      status: 'published',
    })
    .returning({ id: s.learningLessons.id });
  return lesson!.id;
}

test('tool imports and starter playbooks link only to published Pri lessons', async () => {
  const sharedSlug = 'credenciamento-shopee-vinculacao-escala-shop';
  const ze = await seedLesson('ze', sharedSlug, 0);
  const pri = await seedLesson('pri', sharedSlug, 1);
  const archived = await seedLesson('pri', sharedSlug, 0, true);
  const calculatorLesson = await seedLesson('pri', 'titulos-descricao-precificacao', 2);
  const resources = await db
    .insert(s.learningResources)
    .values(
      resourceSlugs.slice(0, 3).map((slug) => ({
        slug,
        groupKey: 'test',
        groupTitle: 'Fixture',
        title: slug,
        description: 'Fixture',
        status: 'published' as const,
      })),
    )
    .returning({ id: s.learningResources.id, slug: s.learningResources.slug });
  resourceIds.push(...resources.map(({ id }) => id));
  const mentor = resources.find(({ slug }) => slug === 'mentora-pri')!.id;
  const artist = resources.find(({ slug }) => slug === 'artista-de-loja')!.id;
  const calculator = resources.find(({ slug }) => slug === 'calculadora-preco-shopee')!.id;
  await db
    .insert(s.learningNodeDrafts)
    .values({ kind: 'resource', nodeId: artist, data: { title: 'Edited' } });
  await db.insert(s.learningResourceLessons).values({ resourceId: mentor, lessonId: pri });

  const releases = await Promise.all([importSllTools(db.$client), importSllTools(db.$client)]);
  expect(releases.filter(({ applied }) => applied)).toEqual([
    { applied: true, resources: 3, links: 2 },
  ]);
  const links = await db
    .select()
    .from(s.learningResourceLessons)
    .where(inArray(s.learningResourceLessons.resourceId, resourceIds));
  expect(
    links
      .filter(({ resourceId }) => resourceId === mentor)
      .map(({ lessonId }) => lessonId)
      .toSorted(),
  ).toEqual([pri, calculatorLesson].toSorted());
  expect(links.filter(({ resourceId }) => resourceId === calculator)).toEqual([
    { resourceId: calculator, lessonId: calculatorLesson },
  ]);
  expect(links.some(({ lessonId }) => lessonId === ze || lessonId === archived)).toBe(false);
  expect(
    await db.query.learningNodeHistory.findFirst({
      where: eq(s.learningNodeHistory.nodeId, mentor),
    }),
  ).toMatchObject({ data: { relatedLessonIds: [pri] } });
  expect(
    await db.query.learningNodeHistory.findFirst({
      where: eq(s.learningNodeHistory.nodeId, artist),
    }),
  ).toBeUndefined();

  await ensureInitialAssistantPlaybooks();
  const playbooks = await db.select().from(s.assistantPlaybooks);
  expect(playbooks).toHaveLength(3);
  expect(playbooks.every(({ actions }) => actions[0]?.lessonId === pri)).toBe(true);
});
