import { index, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth';

export const runtimeHeartbeats = pgTable(
  'runtime_heartbeats',
  {
    id: text('id').primaryKey(),
    service: text('service').notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('runtime_heartbeats_service_seen_idx').on(table.service, table.seenAt)],
);

/** A subscription prepares catalog offers without authorizing publication. */
export const supplierFeedSubscriptions = pgTable(
  'supplier_feed_subscriptions',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    supplierId: text('supplier_id').notNull(),
    refreshId: uuid('refresh_id').defaultRandom().notNull(),
    cursor: text('cursor'),
    updatedAt: timestamp('updated_at', { withTimezone: true }),
    failure: text('failure'),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.supplierId] }),
    index('supplier_feed_subscriptions_due_idx').on(
      table.supplierId,
      table.updatedAt,
      table.userId,
    ),
  ],
);

export const supplierFeedWatermarks = pgTable('supplier_feed_watermarks', {
  supplierId: text('supplier_id').primaryKey(),
  generatedAt: timestamp('generated_at', { withTimezone: true }).notNull(),
});

/** Track each approved write and its outcome. Uncertain writes require reconciliation. */
export const storeAutomationJobs = pgTable(
  'store_automation_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    shopId: text('shop_id').notNull(),
    applicationId: text('application_id').notNull(),
    authorizationId: uuid('authorization_id'),
    kind: text('kind', { enum: ['brand', 'edit', 'clone'] }).notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    sourceFingerprint: text('source_fingerprint'),
    baseline: jsonb('baseline').$type<Record<string, unknown>>(),
    result: jsonb('result').$type<{ itemId: number }>(),
    status: text('status', { enum: ['pending', 'running', 'completed', 'blocked', 'unknown'] })
      .default('pending')
      .notNull(),
    leaseId: uuid('lease_id'),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    failure: text('failure'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('store_automation_jobs_due_idx').on(table.status, table.createdAt),
    // Telas e o robô da marca procuram os pedidos de uma aluna por tipo, do mais novo pro mais antigo.
    index('store_automation_jobs_user_kind_idx').on(table.userId, table.kind, table.createdAt),
  ],
);
