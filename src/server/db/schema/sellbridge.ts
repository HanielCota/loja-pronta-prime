import {
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth';

export const sellBridgeSelections = pgTable(
  'sellbridge_selections',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    area: text('area', { enum: ['loja-pronta', 'sll'] }).notNull(),
    supplierId: uuid('supplier_id').notNull(),
    supplierPage: smallint('supplier_page').notNull(),
    products: jsonb('products').$type<{ id: string; title: string }[]>().notNull(),
    version: integer('version').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.area] })],
);

export const sellBridgeSetupReceipts = pgTable('sellbridge_setup_receipts', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  setupId: uuid('setup_id').notNull(),
  approvalToken: uuid('approval_token').notNull(),
  selectionVersion: integer('selection_version').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
