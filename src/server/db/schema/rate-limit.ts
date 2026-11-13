import { index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/** A counter key combines the rate limit scope and a hash of the identity. */
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').primaryKey(),
    points: integer('points').notNull(),
    expire: timestamp('expire'),
  },
  (table) => [index('rate_limits_expire_idx').on(table.expire, table.key)],
);
