import { index, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
// Drizzle Kit loads this file outside Next.js, without the application path aliases.
import type { DeviceClient } from '../../../features/presence/device';
import { user } from './auth';

/**
 * Latest activity for each account. The browser reports from a visible tab every 30 seconds.
 * The row stores the latest page and browser details without an activity history or IP address.
 */
export const userPresence = pgTable(
  'user_presence',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Canonical page or lesson path, without query strings or fragments. */
    path: text('path').notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    /** Browser-reported user agent. */
    userAgent: text('user_agent'),
    /** Browser-reported device details validated by `deviceClientSchema`. */
    device: jsonb('device').$type<DeviceClient>(),
  },
  (table) => [index('user_presence_last_seen_idx').on(table.lastSeenAt)],
);

/** Visibility is separate from heartbeats so future activity cannot undo an owner's choice. */
export const hiddenUserPresence = pgTable('hidden_user_presence', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  hiddenBy: text('hidden_by').references(() => user.id, { onDelete: 'set null' }),
  hiddenAt: timestamp('hidden_at').defaultNow().notNull(),
});
