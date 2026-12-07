import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  assistantPlaybooks,
  learningLessons,
  learningModules,
  learningStages,
  learningTracks,
} from '@/server/db/schema';
import { starterPlaybooks, type Strategy } from '../model';
import { lockPlaybookStrategy } from './plans';

const lessonSlugs: Record<Strategy, string[]> = {
  organic: [
    'credenciamento-shopee-vinculacao-escala-shop',
    'informacoes-gerenciais',
    'titulos-descricao-precificacao',
    'videos-shopee-videos',
    'videos-shopee-videos',
    'videos-shopee-videos',
    'informacoes-gerenciais',
  ],
  hybrid: [
    'credenciamento-shopee-vinculacao-escala-shop',
    'informacoes-gerenciais',
    'titulos-descricao-precificacao',
    'videos-shopee-videos',
    'introducao-ao-shopee-ads',
    'introducao-ao-shopee-ads',
    'informacoes-gerenciais',
  ],
  paid: [
    'credenciamento-shopee-vinculacao-escala-shop',
    'informacoes-gerenciais',
    'titulos-descricao-precificacao',
    'videos-shopee-videos',
    'introducao-ao-shopee-ads',
    'introducao-ao-shopee-ads',
    'informacoes-gerenciais',
  ],
};
const referencedSlugs = [...new Set(Object.values(lessonSlugs).flat())];

/** Install the approved starter playbooks with lesson references from the Pri catalog. */
export async function ensureInitialAssistantPlaybooks() {
  await db.transaction(async (tx) => {
    const lessons = await tx
      .select({ id: learningLessons.id, slug: learningLessons.slug })
      .from(learningLessons)
      .innerJoin(learningModules, eq(learningModules.id, learningLessons.moduleId))
      .innerJoin(learningStages, eq(learningStages.id, learningModules.stageId))
      .innerJoin(learningTracks, eq(learningTracks.id, learningStages.trackId))
      .where(
        and(
          eq(learningLessons.status, 'published'),
          eq(learningModules.status, 'published'),
          eq(learningStages.status, 'published'),
          eq(learningTracks.status, 'published'),
          eq(learningTracks.expert, 'pri'),
          inArray(learningLessons.slug, referencedSlugs),
          isNull(learningLessons.archivedAt),
          isNull(learningModules.archivedAt),
          isNull(learningStages.archivedAt),
          isNull(learningTracks.archivedAt),
        ),
      )
      .orderBy(
        learningTracks.position,
        learningStages.position,
        learningModules.position,
        learningLessons.position,
        learningLessons.id,
      );
    const lessonIds = new Map<string, string>();
    for (const { id, slug } of lessons) {
      if (!lessonIds.has(slug)) {
        lessonIds.set(slug, id);
      }
    }

    for (const book of starterPlaybooks()) {
      await lockPlaybookStrategy(tx, book.strategy);
      const [published] = await tx
        .select({ id: assistantPlaybooks.id })
        .from(assistantPlaybooks)
        .where(
          and(
            eq(assistantPlaybooks.strategy, book.strategy),
            isNull(assistantPlaybooks.archivedAt),
            sql`${assistantPlaybooks.publishedAt} is not null`,
          ),
        )
        .limit(1);
      if (published) {
        continue;
      }

      const [last] = await tx
        .select({ revision: assistantPlaybooks.revision })
        .from(assistantPlaybooks)
        .where(eq(assistantPlaybooks.strategy, book.strategy))
        .orderBy(desc(assistantPlaybooks.revision))
        .limit(1);
      await tx.insert(assistantPlaybooks).values({
        ...book,
        revision: (last?.revision ?? 0) + 1,
        publishedAt: new Date(),
        actions: book.actions.map((action, index) => ({
          ...action,
          lessonId: lessonIds.get(lessonSlugs[book.strategy][index] ?? '') ?? null,
        })),
      });
    }
  });
}
