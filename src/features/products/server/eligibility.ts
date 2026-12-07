import { sql, type SQLWrapper } from 'drizzle-orm';
import { hotmartProductMappings, hotmartPurchases, studentProducts } from '@/server/db/schema';

/** A compra da Hotmart libera do momento da compra até o vencimento (o vencimento já não conta). */
export function hotmartPurchaseInTerm(now = sql`now()`) {
  return sql<boolean>`(
    ${hotmartPurchases.active}
    and ${hotmartPurchases.purchasedAt} <= ${now}
    and ${hotmartPurchases.expiresAt} > ${now}
  )`;
}

/** Uma compra pode perder uma área e continuar liberando a outra. */
export function hotmartAreaNotRevoked() {
  return sql<boolean>`not exists (
    select 1 from hotmart_purchase_access_revocations r
    where r.transaction = ${hotmartPurchases.transaction}
      and r.product = ${hotmartProductMappings.access}
  )`;
}

/** Check the underlying entitlement on every read; cached membership rows never extend a term. */
export function effectiveProductAccess(
  userId: SQLWrapper | string = studentProducts.userId,
  product: SQLWrapper | string = studentProducts.product,
  now = sql`now()`,
) {
  return sql<boolean>`(
    exists (select 1 from manual_product_grants m
      where m.user_id = ${userId} and m.product = ${product}
        and (m.expires_at is null or m.expires_at > ${now}))
    or exists (select 1 from ${hotmartPurchases}
      join ${hotmartProductMappings}
        on ${hotmartProductMappings.productUcode} = ${hotmartPurchases.productUcode}
      where ${hotmartPurchases.userId} = ${userId}
        and ${hotmartProductMappings.access} = ${product}
        and ${hotmartPurchaseInTerm(now)}
        and ${hotmartAreaNotRevoked()})
    or (${product} = 'sll' and exists (
      select 1 from historical_sll_purchases h where h.user_id = ${userId}
        and h.active and h.revoked_at is null and h.purchased_at <= ${now} and h.expires_at > ${now}))
  )`;
}
