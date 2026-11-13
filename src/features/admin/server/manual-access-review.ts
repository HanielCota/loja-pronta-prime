import { eq, sql } from 'drizzle-orm';
import type { ProductId } from '@/config/products';
import { parsePageNumber } from '@/lib/search-params';
import { db } from '@/server/db';
import { manualProductGrants, user } from '@/server/db/schema';
import { requireAdmin } from './access';

export const MANUAL_ACCESS_REVIEW_PAGE_SIZE = 50;

type GrantRow = { userId: string; email: string; name: string; product: ProductId };

/**
 * Liberação antiga precisa de prova: nunca inventa uma data a partir da migração. Contagem e página
 * saem da mesma consulta, e uma página além da última vira a última.
 */
export async function listUndatedManualGrants(page?: string | string[]) {
  await requireAdmin('/admin/acessos');
  const pageSize = MANUAL_ACCESS_REVIEW_PAGE_SIZE;
  const { rows } = await db.execute<
    (GrantRow | { userId: null }) & { total: number; page: number }
  >(sql`
    with counted as (
      select count(*)::int as total from ${manualProductGrants}
      where ${manualProductGrants.expiresAt} is null
    ), pagination as (
      select total, least(${parsePageNumber(page)}::int, greatest(1, (total - 1) / ${pageSize}::int + 1)) as page
      from counted
    )
    select pagination.total, pagination.page, grants.*
    from pagination
    left join lateral (
      select ${manualProductGrants.userId} as "userId", ${user.email}, ${user.name}, ${manualProductGrants.product}
      from ${manualProductGrants} join ${user} on ${user.id} = ${manualProductGrants.userId}
      where ${manualProductGrants.expiresAt} is null
      order by ${manualProductGrants.userId}, ${manualProductGrants.product}
      limit ${pageSize}
      offset ((pagination.page - 1) * ${pageSize})
    ) grants on true
    order by grants."userId", grants.product
  `);
  const grants: GrantRow[] = [];
  for (const { total: _total, page: _page, ...row } of rows) {
    if (row.userId !== null) {
      grants.push(row);
    }
  }

  return { rows: grants, page: rows[0]?.page ?? 1, total: rows[0]?.total ?? 0 };
}

export async function getAccountManualGrants(userId: string) {
  await requireAdmin(`/admin/contas/${userId}`);
  return db.select().from(manualProductGrants).where(eq(manualProductGrants.userId, userId));
}
