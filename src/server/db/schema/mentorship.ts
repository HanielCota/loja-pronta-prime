import { integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth';

/** Um material de apoio da aula: link (`https://`) ou texto curto, como um e-mail de acesso. */
export type MentorshipMaterial = { label: string; value: string };

export const mentorshipLessons = pgTable('mentorship_lessons', {
  slot: integer('slot').primaryKey(),
  title: text('title').notNull(),
  videoUrl: text('video_url').notNull(),
  materials: jsonb('materials').$type<MentorshipMaterial[]>().default([]).notNull(),
});

export const mentorshipLives = pgTable('mentorship_lives', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  liveUrl: text('live_url'),
  recordingUrl: text('recording_url'),
});

export const mentorshipReviewAccounts = pgTable('mentorship_review_accounts', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
