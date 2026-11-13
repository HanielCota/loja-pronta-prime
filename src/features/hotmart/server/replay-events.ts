import { and, asc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { hotmartEvents } from '@/server/db/schema';
import {
  HOTMART_RETRYABLE_RESULTS,
  HOTMART_REVOCATION_EVENTS,
  hotmartEventForReplay,
  isRetryableHotmartResult,
  staleHotmartEventResult,
} from '../recovery';
import { mentorshipProductUcode } from './mentorship-purchase';
import { processHotmartEvent } from './process-event';

// Um reembolso antigo marcado como "aviso antigo" volta pra fila: a compra pode ter sido gravada depois.
export const pendingHotmartCondition = () =>
  or(
    inArray(hotmartEvents.result, [...HOTMART_RETRYABLE_RESULTS]),
    and(
      eq(hotmartEvents.result, staleHotmartEventResult),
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

/** Reprocessa em lotes, a partir dos dados autenticados guardados pelo webhook. */
export async function replayPendingHotmartEvents(scope?: string | { productIds: number[] }) {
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
        configuredHotmartProduct,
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
      if (!isRetryableHotmartResult(await processHotmartEvent(event))) {
        recovered++;
      }
    } catch (error) {
      failed++;
      console.error('[hotmart] Pending event recovery failed.', {
        eventType: stored.event,
        errorKind: error instanceof Error ? error.name : typeof error,
      });
    }
  }

  return { recovered, failed };
}
