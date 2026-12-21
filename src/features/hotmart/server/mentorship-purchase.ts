import { sql, type SQLWrapper } from 'drizzle-orm';
import { env } from '@/config/env';
import { db } from '@/server/db';
import { hotmartPurchases } from '@/server/db/schema';
import { HOTMART_RETRYABLE_STORED_RESULTS } from '../recovery';

export const mentorshipProductUcode = env.HOTMART_MENTORSHIP_PRODUCT_UCODE;

/**
 * Se a linha atual de `hotmart_purchases` libera a mentoria agora. Fica separada pra visão geral
 * do painel contar a mesma compra que a área da mentoria aceita.
 */
export function mentorshipPurchaseGrantsAccess() {
  const p = hotmartPurchases;
  return sql<boolean>`(
    ${p.active} and ${p.purchasedAt} <= now() and ${p.expiresAt} > now()
    and (
      exists (
        select 1 from hotmart_product_ids n
        where n.access = 'mentorship' and n.product_ucode = ${p.productUcode}
          and (${p.productId} is null or n.product_id = ${p.productId})
      )
      or (
        ${p.productUcode} = ${mentorshipProductUcode ?? null}
        and not exists (
          select 1 from hotmart_product_ids n
          where n.product_id = ${p.productId} or n.product_ucode = ${p.productUcode}
        )
      )
    )
    and not exists (
      select 1 from hotmart_product_mappings m where m.product_ucode = ${p.productUcode}
    )
    and not exists (
      select 1 from hotmart_events e
      where e.transaction = ${p.transaction} and e.product_ucode = ${p.productUcode}
        and (e.product_id is null or ${p.productId} is null or e.product_id = ${p.productId})
        and e.event in ('PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK')
        and e.result in (${sql.join(
          HOTMART_RETRYABLE_STORED_RESULTS.map((result) => sql`${result}`),
          sql`, `,
        )})
    )
  )`;
}

/** Mentorship offers are independent of the course and store mappings. */
export function mentorshipPurchaseExists(userId: string | SQLWrapper) {
  return sql<boolean>`exists (
    select 1 from ${hotmartPurchases}
    where ${hotmartPurchases.userId} = ${userId} and ${mentorshipPurchaseGrantsAccess()}
  )`;
}

export async function hasMentorshipPurchase(userId: string) {
  const {
    rows: [row],
  } = await db.execute<{ granted: boolean }>(
    sql`select ${mentorshipPurchaseExists(userId)} as granted`,
  );
  return row?.granted === true;
}
