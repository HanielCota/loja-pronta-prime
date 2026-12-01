import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { COMMUNITY_POST_MAX_LENGTH } from '../../../features/community/model';
import { user } from './auth';

export const communityPosts = pgTable(
  'community_posts',
  {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    submissionId: uuid('submission_id').notNull(),
    // Remover limpa o texto e guarda a chave para um reenvio antigo não recriar o post.
    body: text('body'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('community_posts_author_submission_key').on(table.authorId, table.submissionId),
    index('community_posts_feed_idx')
      .on(table.id.desc())
      .where(sql`${table.body} is not null`),
    check(
      'community_posts_body_length_check',
      sql`char_length(${table.body}) between 1 and ${sql.raw(String(COMMUNITY_POST_MAX_LENGTH))}`,
    ),
  ],
);
