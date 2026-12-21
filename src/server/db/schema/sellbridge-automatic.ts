import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { AutomaticSetupRequest } from '@/features/automatic-store/setup-products';
import { user } from './auth';
import { storeTemplates } from './store-templates';

/**
 * A conta da aluna no SellBridge, criada ou ligada na compra (POST /accounts). A linha nasce
 * pendente na mesma transação da compra; o envio acontece fora dela e é repetido até dar certo.
 * O CPF só fica aqui enquanto o pedido não foi aceito: depois é apagado.
 */
export const sellBridgeAccounts = pgTable(
  'sellbridge_accounts',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    outcome: text('outcome', {
      enum: ['pending', 'created', 'linked_by_email', 'linked_by_cpf', 'needs_support'],
    })
      .notNull()
      .default('pending'),
    organizationId: text('organization_id'),
    supportTicketId: text('support_ticket_id'),
    // Conta que já existia: a aluna entrou uma vez no SellBridge com a senha de lá (account.confirmed).
    ownerConfirmedAt: timestamp('owner_confirmed_at', { withTimezone: true }),
    transaction: text('transaction').notNull(),
    productUcode: text('product_ucode').notNull(),
    purchasedAt: timestamp('purchased_at', { withTimezone: true }).notNull(),
    pendingCpf: text('pending_cpf'),
    // Uma recompra muda o corpo do envio. As repetições da mesma compra mantêm a chave.
    requestKey: text('request_key'),
    lastError: text('last_error'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('sellbridge_accounts_pending_idx')
      .on(table.nextAttemptAt)
      .where(sql`${table.outcome} = 'pending'`),
    // A lista de lojas do admin lê as mais recentes primeiro, sem ordenar a tabela inteira.
    index('sellbridge_accounts_updated_idx').on(table.updatedAt.desc(), table.userId),
  ],
);

/** Onde a aluna está no caminho automático: termos, nicho, Shopee e montagem da loja. */
export const sellBridgeOnboarding = pgTable(
  'sellbridge_onboarding',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    niche: text('niche'),
    termsVersion: text('terms_version'),
    termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
    publishAuthorizedAt: timestamp('publish_authorized_at', { withTimezone: true }),
    connectionId: uuid('connection_id'),
    connectionStatus: text('connection_status', {
      enum: ['started', 'connected', 'failed'],
    }),
    connectionFailure: text('connection_failure'),
    shopId: text('shop_id'),
    shopName: text('shop_name'),
    shopUrl: text('shop_url'),
    templateId: uuid('template_id').references(() => storeTemplates.id, { onDelete: 'set null' }),
    setupId: uuid('setup_id'),
    setupRequest: jsonb('setup_request').$type<{ key: string; body: AutomaticSetupRequest }>(),
    setupStatus: text('setup_status', {
      enum: ['sending', 'awaiting_approval', 'running', 'completed', 'failed'],
    }),
    setupError: text('setup_error'),
    // Quem pegou o envio (setup_status = 'sending'). Uma execução atrasada, vencido o prazo, não
    // grava por cima do que outra já terminou: toda gravação depois da rede confere este id.
    setupClaimId: uuid('setup_claim_id'),
    // Sem o piloto automático, a loja montada espera o suporte conferir antes de ir para a Shopee.
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: text('approved_by').references(() => user.id, { onDelete: 'set null' }),
    // Produtos publicados por montagens anteriores: uma nova tentativa nunca os manda de novo.
    publishedProductIds: jsonb('published_product_ids')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    noticeSeenAt: timestamp('notice_seen_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    // O worker procura as montagens paradas a cada volta (retryStalledSetups).
    index('sellbridge_onboarding_stalled_idx')
      .on(table.updatedAt)
      .where(
        sql`${table.connectionStatus} = 'connected' and (${table.setupStatus} is null or ${table.setupStatus} in ('sending', 'awaiting_approval'))`,
      ),
  ],
);

/** Um produto da montagem automática, atualizado pelos avisos do SellBridge. */
export const sellBridgeSetupItems = pgTable(
  'sellbridge_setup_items',
  {
    setupId: uuid('setup_id').notNull(),
    productId: text('product_id').notNull(),
    title: text('title').notNull(),
    status: text('status', { enum: ['queued', 'published', 'failed', 'skipped'] }).notNull(),
    code: text('code'),
    listingUrl: text('listing_url'),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [primaryKey({ columns: [table.setupId, table.productId] })],
);

/**
 * Configuração da montagem automática, na linha `main`. Desligado (o padrão), cada loja espera a
 * aprovação do suporte antes de publicar; ligado, publica sozinha assim que a Shopee é ligada.
 */
export const storeSetupSettings = pgTable('store_setup_settings', {
  id: text('id').primaryKey(),
  autopilot: boolean('autopilot').notNull().default(false),
  updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Avisos já tratados: o SellBridge repete o mesmo id nas novas tentativas. */
export const sellBridgeEventReceipts = pgTable('sellbridge_event_receipts', {
  eventId: uuid('event_id').primaryKey(),
  type: text('type').notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
});
