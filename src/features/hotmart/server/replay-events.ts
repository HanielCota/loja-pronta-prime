import { and, asc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { hotmartEvents } from '@/server/db/schema';
import type { AdminSessionActor } from '@/features/admin/server/current-session';
import {
  HOTMART_RETRYABLE_STORED_RESULTS,
  HOTMART_REVOCATION_EVENTS,
  canRetryStoredHotmartEvent,
  hotmartEventForReplay,
  STALE_HOTMART_STORED_RESULTS,
} from '../recovery';
import { mentorshipProductUcode } from './mentorship-purchase';
import { HotmartReplayAccessChangedError, processHotmartEvent } from './process-event';

// Um reembolso antigo marcado como "aviso antigo" volta pra fila: a compra pode ter sido gravada depois.
export const pendingHotmartCondition = () =>
  or(
    inArray(hotmartEvents.result, [...HOTMART_RETRYABLE_STORED_RESULTS]),
    and(
      inArray(hotmartEvents.result, [...STALE_HOTMART_STORED_RESULTS]),
      inArray(hotmartEvents.event, [...HOTMART_REVOCATION_EVENTS]),
    ),
  );

// As qualificações explícitas preservam a tabela externa nas subconsultas do Drizzle.
export const configuredHotmartProduct = sql<boolean>`(
  exists (select 1 from hotmart_product_mappings m
    where m.product_ucode = "hotmart_events"."product_ucode")
  or exists (select 1 from hotmart_product_ids n
    where n.product_id = "hotmart_events"."product_id"
      or n.product_ucode = "hotmart_events"."product_ucode")
  or coalesce("hotmart_events"."product_ucode" = ${mentorshipProductUcode ?? null}, false)
)`;

// O reembolso de uma compra já gravada resolve mesmo sem o produto mapeado. Vale também pra
// compra do histórico importado do SLL, desde que o ID do produto do aviso bata com o dela.
export const recordedHotmartRevocation = and(
  inArray(hotmartEvents.event, [...HOTMART_REVOCATION_EVENTS]),
  sql<boolean>`(exists (
    select 1 from hotmart_purchases p
    where p.transaction = "hotmart_events"."transaction"
      and p.product_ucode = "hotmart_events"."product_ucode"
      and (p.product_id is null or "hotmart_events"."product_id" is null
        or p.product_id = "hotmart_events"."product_id")
  ) or exists (
    select 1 from historical_sll_purchases h
    where h.transaction = "hotmart_events"."transaction"
      and ("hotmart_events"."product_id" is null
        or h.source_product_id = "hotmart_events"."product_id"::text)
  ))`,
);

/** Reprocessa em lotes, a partir dos dados autenticados guardados pelo webhook. */
export async function replayPendingHotmartEvents(
  scope?: string | { productIds: number[] },
  actor?: AdminSessionActor,
) {
  const productFilter = !scope
    ? undefined
    : typeof scope === 'string'
      ? eq(hotmartEvents.productUcode, scope)
      : or(
          inArray(hotmartEvents.productId, scope.productIds),
          sql`"hotmart_events"."product_id" is null and exists (
            select 1 from hotmart_product_ids n
            where ${inArray(sql`n.product_id`, scope.productIds)}
              and n.product_ucode = "hotmart_events"."product_ucode"
          )`,
        );
  const events = await db
    .select()
    .from(hotmartEvents)
    .where(
      and(
        pendingHotmartCondition(),
        or(configuredHotmartProduct, recordedHotmartRevocation),
        productFilter,
        isNotNull(hotmartEvents.eventCreatedAt),
        isNotNull(hotmartEvents.eventVersion),
        or(
          inArray(hotmartEvents.event, [...HOTMART_REVOCATION_EVENTS]),
          isNotNull(hotmartEvents.orderedAt),
        ),
      ),
    )
    .orderBy(
      sql`case when ${hotmartEvents.event} in ('PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK') then 0 else 1 end`,
      asc(hotmartEvents.receivedAt),
      asc(hotmartEvents.id),
    )
    .limit(50);
  let recovered = 0;
  let failed = 0;
  for (const stored of events) {
    const event = hotmartEventForReplay(stored);
    if (!event) {
      continue;
    }

    try {
      const result = await processHotmartEvent(event, undefined, actor);
      if (result !== 'Aviso já recebido.' && !canRetryStoredHotmartEvent(result, event.event)) {
        recovered++;
      }
    } catch (error) {
      // O aviso continua pendente para a próxima tentativa; o log não expõe dados da compradora.
      failed++;
      // Quem iniciou perdeu o acesso de administrador: o resto do lote espera outra pessoa.
      if (error instanceof HotmartReplayAccessChangedError) {
        break;
      }

      console.error('[hotmart] Pending event recovery failed.', {
        eventType: stored.event,
        errorKind: error instanceof Error ? error.name : typeof error,
      });
    }
  }

  return { recovered, failed };
}
