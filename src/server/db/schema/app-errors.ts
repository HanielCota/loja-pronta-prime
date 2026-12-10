import { index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
// Caminho relativo: o drizzle-kit lê este arquivo fora do Next, sem os atalhos "@/".
import type { ErrorKind, ErrorSource } from '../../../features/errors/report';
import { user } from './auth';

/**
 * Erros da plataforma, agrupados: o mesmo erro na mesma página é uma linha só, com quantas vezes
 * aconteceu e o último exemplo. Guarda só o caminho da página (sem a busca do endereço), nunca
 * quem estava usando, exceto as falhas da loja automática (`automatic-store`), que trazem o e-mail
 * da aluna. Uma ocorrência nova reabre o grupo resolvido.
 */
export const appErrors = pgTable(
  'app_errors',
  {
    /** Hash de `fingerprintKey` (origem, tipo, nome, mensagem sem números e molde da página). */
    fingerprint: text('fingerprint').primaryKey(),
    source: text('source').$type<ErrorSource>().notNull(),
    kind: text('kind').$type<ErrorKind>().notNull(),
    name: text('name').notNull(),
    /** A mensagem da última ocorrência. */
    message: text('message').notNull(),
    stack: text('stack'),
    /** O molde da página, como `/sll/aula/[id]`. */
    route: text('route').notNull(),
    lastPath: text('last_path').notNull(),
    method: text('method'),
    /** O código que a tela de erro mostra pra aluna ("Código do erro"). */
    lastDigest: text('last_digest'),
    occurrences: integer('occurrences').notNull().default(1),
    firstSeenAt: timestamp('first_seen_at').defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at'),
    resolvedBy: text('resolved_by').references(() => user.id, { onDelete: 'set null' }),
  },
  (table) => [index('app_errors_last_seen_idx').on(table.lastSeenAt)],
);
