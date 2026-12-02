import { sql, type SQLWrapper } from 'drizzle-orm';
import { env } from '@/config/env';
import { db } from '@/server/db';
import { HOTMART_RETRYABLE_RESULTS } from '../recovery';

export const mentorshipProductUcode = env.HOTMART_MENTORSHIP_PRODUCT_UCODE;

/** Mentorship offers are independent of the course and store mappings. */
export function mentorshipPurchaseExists(userId: string | SQLWrapper) {
  return sql<boolean>`exists (
    select 1 from hotmart_purchases p
    where p.user_id = ${userId}
      and p.active and p.purchased_at <= now() and p.expires_at > now()
      and (
        exists (
          select 1 from hotmart_product_ids n
          where n.access = 'mentorship' and n.product_ucode = p.product_ucode
            and (p.product_id is null or n.product_id = p.product_id)
        )
        or (
          p.product_ucode = ${mentorshipProductUcode ?? null}
          and not exists (
            select 1 from hotmart_product_ids n
            where n.product_id = p.product_id or n.product_ucode = p.product_ucode
          )
        )
      )
      and not exists (
        select 1 from hotmart_product_mappings m where m.product_ucode = p.product_ucode
      )
      and not exists (
        select 1 from hotmart_events e
        where e.transaction = p.transaction and e.product_ucode = p.product_ucode
          and (e.product_id is null or p.product_id is null or e.product_id = p.product_id)
          and e.event in ('PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK')
          and e.result in (${sql.join(
            HOTMART_RETRYABLE_RESULTS.map((result) => sql`${result}`),
            sql`, `,
          )})
      )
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
