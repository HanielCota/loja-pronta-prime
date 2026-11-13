import { and, desc, ilike, or, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { hotmartEvents } from '@/server/db/schema';
import { requireAdmin } from '@/features/admin/server/access';
import { MAX_PAGE } from '@/lib/search-params';
import { configuredHotmartProduct, pendingHotmartCondition } from './replay-events';

// O resumo do painel conta as pendências com a mesma regra desta lista.

export const HOTMART_PENDING_PAGE_SIZE = 25;

export async function getHotmartPendingState(query: string, page: number) {
  await requireAdmin('/admin/hotmart');
  const pageNumber = Number.isSafeInteger(page) ? Math.min(MAX_PAGE, Math.max(1, page)) : 1;
  const term = query.trim().slice(0, 120);
  const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
  const where = and(
    pendingHotmartCondition(),
    term
      ? or(
          ilike(hotmartEvents.buyerEmail, pattern),
          ilike(hotmartEvents.productName, pattern),
          ilike(hotmartEvents.productUcode, pattern),
          ilike(hotmartEvents.transaction, pattern),
          sql`${hotmartEvents.productId}::text ilike ${pattern}`,
        )
      : undefined,
  );
  const [events, [count], [all]] = await Promise.all([
    db
      .select({ event: hotmartEvents, configured: configuredHotmartProduct })
      .from(hotmartEvents)
      .where(where)
      .orderBy(desc(hotmartEvents.receivedAt), desc(hotmartEvents.id))
      .limit(HOTMART_PENDING_PAGE_SIZE)
      .offset((pageNumber - 1) * HOTMART_PENDING_PAGE_SIZE),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(hotmartEvents)
      .where(where),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(hotmartEvents)
      .where(pendingHotmartCondition()),
  ]);
  return { events, total: count?.total ?? 0, all: all?.total ?? 0 };
}
