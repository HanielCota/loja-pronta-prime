import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
  learningContentBlocks,
  learningLessons,
  learningModules,
  learningStages,
} from '@/server/db/schema';

export type CatalogRows = {
  stages: (typeof learningStages.$inferInsert)[];
  modules: (typeof learningModules.$inferInsert)[];
  lessons: (typeof learningLessons.$inferInsert)[];
  videos: (typeof learningContentBlocks.$inferInsert)[];
};

/** Grava cada nível do curso embutido depois que os pais já existem. */
export async function insertCatalogRows(db: NodePgDatabase, rows: CatalogRows) {
  if (rows.stages.length > 0) {
    await db.insert(learningStages).values(rows.stages);
  }

  if (rows.modules.length > 0) {
    await db.insert(learningModules).values(rows.modules);
  }

  // Aulas relacionadas podem vir depois no mesmo comando: a chave estrangeira confere tudo junto.
  if (rows.lessons.length > 0) {
    await db.insert(learningLessons).values(rows.lessons);
  }

  if (rows.videos.length > 0) {
    await db.insert(learningContentBlocks).values(rows.videos);
  }
}
