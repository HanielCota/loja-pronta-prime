import { and, desc, ilike, or, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { hotmartEvents } from '@/server/db/schema';
import { requireAdmin } from '@/features/admin/server/access';
import { normalizeSearchTerm, parsePageNumber } from '@/lib/search-params';
import {
  configuredHotmartProduct,
  pendingHotmartCondition,
  recordedHotmartRevocation,
} from './replay-events';

// O resumo do painel conta as pendências com a mesma regra desta lista.

export const HOTMART_PENDING_PAGE_SIZE = 25;

export async function getHotmartPendingState(query?: string | string[], page?: string | string[]) {
  await requireAdmin('/admin/hotmart');
  const term = normalizeSearchTerm(query, 120);
  const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
  const match = term
    ? or(
        ilike(hotmartEvents.buyerEmail, pattern),
        ilike(hotmartEvents.productName, pattern),
        ilike(hotmartEvents.productUcode, pattern),
        ilike(hotmartEvents.transaction, pattern),
        sql`${hotmartEvents.productId}::text ilike ${pattern}`,
      )
    : undefined;
  const pending = pendingHotmartCondition();
  return db.transaction(
    async (tx) => {
      const [counts] = await tx
        .select({
          all: sql<number>`count(*)::int`,
          total: match
            ? sql<number>`count(*) filter (where ${match})::int`
            : sql<number>`count(*)::int`,
        })
        .from(hotmartEvents)
        .where(pending);
      const all = counts?.all ?? 0;
      const total = counts?.total ?? 0;
      const pageNumber = Math.min(
        parsePageNumber(page),
        Math.max(1, Math.ceil(total / HOTMART_PENDING_PAGE_SIZE)),
      );
      const events =
        total > 0
          ? await tx
              .select({
                event: hotmartEvents,
                configured: configuredHotmartProduct,
                recordedRevocation: sql<boolean>`coalesce(${recordedHotmartRevocation}, false)`,
              })
              .from(hotmartEvents)
              .where(and(pending, match))
              .orderBy(desc(hotmartEvents.receivedAt), desc(hotmartEvents.id))
              .limit(HOTMART_PENDING_PAGE_SIZE)
              .offset((pageNumber - 1) * HOTMART_PENDING_PAGE_SIZE)
          : [];
      return { query: term, page: pageNumber, events, total, all };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}
