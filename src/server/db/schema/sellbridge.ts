import { integer, jsonb, pgTable, primaryKey, smallint, text, uuid } from 'drizzle-orm/pg-core';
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
