import { and, eq, gt, sql } from 'drizzle-orm';
import type { ProductId } from '@/config/products';
import { getParam, parsePageNumber } from '@/lib/search-params';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { db } from '@/server/db';
import { session, studentProducts, user } from '@/server/db/schema';
import { getStoreOverview } from '@/features/loja-pronta/server/overview';
import { requireAdmin } from './access';

export const ACCOUNTS_PAGE_SIZE = 50;
export const ACCOUNTS_QUERY_LIMIT = 120;

type AccountRow = Pick<
  typeof user.$inferSelect,
  'id' | 'name' | 'email' | 'role' | 'banned' | 'createdAt'
> & {
  products: ProductId[];
};
type AccountPageRow = Omit<AccountRow, 'createdAt'> & { createdAtMs: number };

/**
 * Lista as contas mais novas primeiro; a busca procura no nome e no email. Contagem, página e
 * produtos saem de uma consulta só (a mesma foto do banco), e uma página além da última vira a
 * última.
 */
export async function listAccounts({
  query,
  page,
}: {
  query: string | string[] | undefined;
  page: string | string[] | undefined;
}) {
  await requireAdmin('/admin/contas');
  // O mesmo teto da busca de leads: nome e email não passam disso.
  const term = (getParam(query) ?? '')
    .replaceAll('\0', '')
    .trim()
    .slice(0, ACCOUNTS_QUERY_LIMIT)
    .toWellFormed();
  const requestedPage = parsePageNumber(page);
  // Escapa os curingas do LIKE: "%" ou "_" digitados valem como texto.
  const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
  const where = term
    ? sql`where ${user.name} ilike ${pattern} or ${user.email} ilike ${pattern}`
    : sql``;
  const { rows } = await db.execute<
    (AccountPageRow | { id: null }) & { total: number; page: number }
  >(sql`
    with counted as (
      select count(*)::int as total from ${user} ${where}
    ), pagination as (
      select total, least(${requestedPage}::int, greatest(1, (total - 1) / ${ACCOUNTS_PAGE_SIZE}::int + 1)) as page
      from counted
    )
    select pagination.total, pagination.page, accounts.id, accounts.name, accounts.email,
      accounts.role, accounts.banned,
      extract(epoch from accounts.created_at)::double precision * 1000 as "createdAtMs",
      array(select ${studentProducts.product} from ${studentProducts}
        where ${studentProducts.userId} = accounts.id and ${effectiveProductAccess()}
        order by ${studentProducts.product}) as products
    from pagination
    left join lateral (
      select ${user.id}, ${user.name}, ${user.email}, ${user.role}, ${user.banned}, ${user.createdAt}
      from ${user} ${where}
      order by ${user.createdAt} desc, ${user.id} desc
      limit ${ACCOUNTS_PAGE_SIZE}
      offset ((pagination.page - 1) * ${ACCOUNTS_PAGE_SIZE})
    ) accounts on true
    order by accounts.created_at desc, accounts.id desc
  `);
  const accounts: AccountRow[] = [];
  for (const row of rows) {
    if (row.id !== null) {
      const { total: _total, page: _page, createdAtMs, ...account } = row;
      accounts.push({ ...account, createdAt: new Date(createdAtMs) });
    }
  }

  return { query: term, page: rows[0]?.page ?? 1, total: rows[0]?.total ?? 0, accounts };
}

/** Tudo o que a tela de uma conta mostra; null quando a conta não existe. Sessão vencida não conta. */
export async function getAccount(id: string) {
  await requireAdmin(`/admin/contas/${id}`);
  const account = await db.query.user.findFirst({ where: eq(user.id, id) });
  if (!account) {
    return null;
  }

  const [products, overview, [opened]] = await Promise.all([
    db
      .select()
      .from(studentProducts)
      .where(and(eq(studentProducts.userId, id), effectiveProductAccess())),
    getStoreOverview(id),
    db
      .select({ sessions: sql<number>`count(*)::int` })
      .from(session)
      .where(
        and(
          eq(session.userId, id),
          gt(session.expiresAt, sql`statement_timestamp() at time zone 'UTC'`),
        ),
      ),
  ]);

  const storePhase =
    overview.phase > 1 || overview.conversation !== 'nao-comecou' ? overview.phase : null;
  return { account, products, storePhase, sessions: opened?.sessions ?? 0 };
}
