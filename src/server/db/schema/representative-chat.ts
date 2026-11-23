import { customType, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth';

const bytes = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

export const representativeTurns = pgTable(
  'representative_turns',
  {
    id: uuid('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    representative: text('representative').notNull(),
    message: text('message').notNull(),
    image: bytes('image'),
    status: text('status', { enum: ['pending', 'ready', 'failed'] }).notNull(),
    answer: text('answer'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('representative_turns_history_idx').on(
      table.userId,
      table.representative,
      table.createdAt,
    ),
  ],
);
