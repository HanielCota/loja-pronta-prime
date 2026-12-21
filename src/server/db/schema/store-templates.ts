import { sql } from 'drizzle-orm';
import { check, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { StoreTemplateProduct } from '../../../features/loja-pronta/store-templates';
import { user } from './auth';

/**
 * Modelos de Loja Pronta que a equipe cria no admin (ver features/loja-pronta/store-templates.ts).
 * Os produtos vêm da SellBridge: guardamos o ID e o nome do momento da escolha, pra a lista
 * continuar legível quando a SellBridge está fora do ar. Preço e estoque ficam lá.
 */
export const storeTemplates = pgTable(
  'store_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    niche: text('niche').notNull(),
    storeName: text('store_name').notNull(),
    description: text('description').notNull(),
    logoStyle: text('logo_style').notNull(),
    logoColor: text('logo_color').notNull(),
    logoFeelings: jsonb('logo_feelings')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Desconto da loja na Shopee, em %; `null` sem promoção (ver STORE_TEMPLATE_DISCOUNTS). */
    discountPercent: integer('discount_percent'),
    /** Fornecedor da SellBridge (ID e nome na hora da escolha). */
    supplierId: text('supplier_id'),
    supplierName: text('supplier_name'),
    products: jsonb('products')
      .$type<StoreTemplateProduct[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check('store_templates_products_count_check', sql`jsonb_array_length(${table.products}) <= 20`),
    check(
      'store_templates_discount_check',
      // Os mesmos degraus de STORE_TEMPLATE_DISCOUNTS (5% a 30%).
      sql`${table.discountPercent} is null or ${table.discountPercent} in (5, 10, 15, 20, 25, 30)`,
    ),
    check(
      'store_templates_supplier_check',
      sql`jsonb_array_length(${table.products}) = 0 or ${table.supplierId} is not null`,
    ),
  ],
);
