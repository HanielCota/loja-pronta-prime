import { sql } from 'drizzle-orm';
import { env } from '@/config/env';
import { db } from '@/server/db';
import { productIdentityConflict } from '@/features/hotmart/server/product-identity';
import type { HotmartProductRow, MetricsPeriod } from '../sll-metrics';

// O histórico também guarda avisos rejeitados. Um código de transação sozinho não prova
// que a devolução pertence à compra, principalmente quando chega por outra conta.
export const matchingEvents = sql`
  avisos as (
    select e.id, e.transaction, e.product_ucode, e.product_id, e.product_name, e.event,
           coalesce(e.ordered_at, h.purchased_at) as ordered_at,
           coalesce(e.event_created_at, e.received_at at time zone 'UTC') as occurred_at
    from hotmart_events e
    left join hotmart_purchases p on p.transaction = e.transaction
    left join historical_sll_purchases h on h.transaction = e.transaction
    where (h.transaction is null or e.product_id is null or h.source_product_id = e.product_id::text)
      and e.result <> ${productIdentityConflict}
      and (p.transaction is null or (
        p.product_ucode = e.product_ucode
        and (p.product_id is null or e.product_id is null or p.product_id = e.product_id)
      ))
      and not exists (
        select 1 from hotmart_product_ids i
        where (i.product_id = e.product_id and i.product_ucode <> e.product_ucode)
           or (i.product_ucode = e.product_ucode and i.product_id <> e.product_id)
      )
  )`;

// A mesma regra vale para o grupo de compradores e para a data do reembolso.
// Se ainda restarem duas identidades para uma transação, a atribuição fica pendente.
export const consistentIdentity = sql`
  count(distinct product_ucode) = 1 and count(distinct product_id) <= 1`;

type ReportRow = HotmartProductRow & {
  salesDays: Record<string, number> | null;
  refundDays: Record<string, number> | null;
};

/** Uma linha por código, inclusive ofertas sem vínculo e cadastros que nunca enviaram aviso. */
export async function getHotmartReport(period: MetricsPeriod) {
  const start = sql`${period.start.toISOString()}::timestamptz`;
  const end = sql`${period.end.toISOString()}::timestamptz`;
  const { rows } = await db.execute<ReportRow>(sql`
    with ${matchingEvents},
    eventos_por_compra as (
      select transaction, min(product_ucode) as code, min(product_id) as product_id,
             min(ordered_at) as ordered_at,
             min(occurred_at) filter (where event in ('PURCHASE_APPROVED','PURCHASE_COMPLETE')) as approved_at,
             min(occurred_at) filter (where event in ('PURCHASE_REFUNDED','PURCHASE_CHARGEBACK')) as refunded_at,
             (array_agg(event order by occurred_at, id)
               filter (where event in ('PURCHASE_REFUNDED','PURCHASE_CHARGEBACK')))[1] = 'PURCHASE_CHARGEBACK' as chargeback,
             max(occurred_at) filter (where event = 'PURCHASE_PROTEST') as requested_at,
             max(occurred_at) filter (where event in ('PURCHASE_APPROVED','PURCHASE_COMPLETE','PURCHASE_CANCELED')) as resolved_at
      from avisos
      group by transaction
      having ${consistentIdentity}
    ),
    historico as (
      select e.product_ucode as code,
             (array_agg(e.product_name order by e.received_at desc, e.id)
                filter (where e.product_name is not null and t.transaction is not null))[1] as name,
             count(*) filter (where t.transaction is null)::int as conflicts
      from hotmart_events e left join avisos a on a.id = e.id
      left join eventos_por_compra t on t.transaction = a.transaction
      group by 1
    ),
    transacoes as (
      select coalesce(p.product_ucode, e.code) as code, coalesce(p.product_id, e.product_id) as product_id,
             p.purchased_at, e.refunded_at, coalesce(p.purchased_at, e.ordered_at) as purchase_date,
             e.approved_at, e.requested_at, e.resolved_at, e.chargeback,
             p.purchased_at is null and e.approved_at is not null
               and coalesce(e.ordered_at, e.approved_at) >= ${start}
               and coalesce(e.ordered_at, e.approved_at) < ${end} as unrecorded
      from hotmart_purchases p full join eventos_por_compra e using (transaction)
    ),
    -- A data seleciona a compra. O desfecho pode ter chegado depois, inclusive fora do período.
    -- Um pedido encerrado não volta a ficar aberto por uma entrega atrasada do mesmo aviso.
    compras_por_id as (
      select t.code, coalesce(t.product_id, i.product_id)::text as id,
             count(*)::int as purchases,
             bool_or(t.requested_at is not null) as "hasRequests",
             count(*) filter (where t.refunded_at is null and t.requested_at is not null
               and (t.resolved_at is null or t.requested_at > t.resolved_at))::int as pending,
             count(*) filter (where t.refunded_at is not null and not t.chargeback)::int as returned,
             count(*) filter (where t.chargeback)::int as chargebacks
      from transacoes t
      left join hotmart_product_ids i on i.product_ucode = t.code
      where t.purchase_date >= ${start} and t.purchase_date < ${end}
        and (t.purchased_at is not null or t.approved_at is not null
          or t.refunded_at is not null or t.requested_at is not null)
      group by 1, 2
    ),
    compras_por_produto as (
      select code, json_agg(c order by purchases desc, id) as cohorts
      from compras_por_id c group by code
    ),
    vinculos as (
      select product_ucode as code, access from hotmart_product_mappings
      union select product_ucode, access from hotmart_product_ids where product_ucode is not null
      union select t.code, i.access from transacoes t join hotmart_product_ids i using (product_id)
        where i.product_ucode is null
      union select ${env.HOTMART_MENTORSHIP_PRODUCT_UCODE ?? null}::text, 'mentorship'
    ),
    produtos as (
      select code from historico union select code from transacoes
      union select code from vinculos where code is not null
    ),
    movimentos as (
      select code, purchased_at as moment, 'sale' as kind from transacoes
      where purchased_at >= ${start} and purchased_at < ${end}
      union all
      select code, refunded_at, case
        when purchase_date is null or purchase_date > refunded_at then 'unknown'
        when purchase_date < ${start} then 'earlier' else 'current' end
      from transacoes where refunded_at >= ${start} and refunded_at < ${end}
    ),
    dias as (
      select code, to_char(moment at time zone 'America/Sao_Paulo','YYYY-MM-DD') as day,
             count(*) filter (where kind = 'sale')::int as sales,
             count(*) filter (where kind <> 'sale')::int as refunds,
             count(*) filter (where kind = 'earlier')::int as earlier,
             count(*) filter (where kind = 'unknown')::int as unknown
      from movimentos group by 1, 2
    ),
    totais as (
      select code, sum(sales)::int as sales, sum(refunds)::int as refunds,
             sum(earlier)::int as earlier, sum(unknown)::int as unknown,
             json_object_agg(day, sales) as sales_days, json_object_agg(day, refunds) as refund_days
      from dias group by code
    ),
    identificadores as (
      select code, array_agg(distinct product_id::text) filter (where product_id is not null) as ids,
             count(*) filter (where unrecorded)::int as unrecorded
      from transacoes group by code
    )
    select p.code, array(select distinct id from unnest(
             coalesce(t.ids, '{}') || array[i.product_id::text]
           ) id where id is not null order by id) as ids,
           h.name, array(select access from vinculos v where v.code = p.code order by access) as areas,
           h.code is not null as received, coalesce(h.conflicts,0) as conflicts,
           coalesce(d.sales,0) as sales, coalesce(d.refunds,0) as refunds,
           coalesce(d.earlier,0) as earlier, coalesce(d.unknown,0) as unknown,
           coalesce(t.unrecorded,0) as unrecorded,
           d.sales_days as "salesDays", d.refund_days as "refundDays", coalesce(c.cohorts, '[]'::json) as cohorts
    from produtos p
    left join historico h using (code)
    left join totais d using (code)
    left join identificadores t using (code)
    left join compras_por_produto c using (code)
    left join hotmart_product_ids i on i.product_ucode = p.code
    union all
    select null, array[i.product_id::text], null, array[i.access], false, 0, 0, 0, 0, 0, 0, null, null, '[]'::json
    from hotmart_product_ids i where i.product_ucode is null
      and not exists (select 1 from transacoes t where t.product_id = i.product_id)
    order by sales desc, refunds desc, name, code
  `);

  const sll = rows.filter((row) => row.areas.includes('sll'));
  function daily(key: 'salesDays' | 'refundDays') {
    return period.days.map((day) => ({
      day,
      count: sll.reduce((sum, row) => sum + (row[key]?.[day] ?? 0), 0),
    }));
  }
  const total = sll.reduce((sum, row) => sum + row.refunds, 0);
  const earlier = sll.reduce((sum, row) => sum + row.earlier, 0);
  const unknown = sll.reduce((sum, row) => sum + row.unknown, 0);
  return {
    products: rows,
    purchasesByDay: daily('salesDays'),
    refundsByDay: daily('refundDays'),
    refundsInPeriod: {
      total,
      fromEarlierPurchases: earlier,
      fromPeriodPurchases: total - earlier - unknown,
      unknown,
    },
  };
}
