import { sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { describePresence } from '@/features/presence/presence';
import {
  fillDays,
  resolveMetricsPeriod,
  type DailyCount,
  type MetricsPeriod,
  type RefundLesson,
  type RefundRow,
} from '../sll-metrics';

/**
 * Métricas do SLL para os donos: quem comprou no período, se entrou, se viu a aula de
 * boas-vindas e outras aulas, e como foi o caminho de quem pediu reembolso.
 *
 * "Reembolsou" é a compra com reembolso ou chargeback já avisado pela Hotmart. O pedido ainda
 * em análise na Hotmart não chega à plataforma, então essa pessoa aparece em "Ficou".
 * "Assistiu" é passar de 30 segundos no vídeo ou concluir a aula.
 */

export type BuyerGroup = 'refunded' | 'stayed' | 'other';

export type GroupFunnel = {
  people: number;
  entered: number;
  openedWelcome: number;
  watchedWelcome: number;
  openedAnyLesson: number;
  watchedAnyLesson: number;
  lastSeenOnSettings: number;
};

export type LastPlace = { label: string; count: number };

/** Reembolsos feitos dentro do período, de qualquer compra do SLL (a conta da Hotmart). */
export type RefundsInPeriod = {
  total: number;
  fromEarlierPurchases: number;
  fromPeriodPurchases: number;
};

export type SllMetrics = {
  groups: Record<BuyerGroup, GroupFunnel>;
  total: GroupFunnel;
  purchasesByDay: DailyCount[];
  /** Pela data do reembolso, de qualquer compra do SLL. */
  refundsByDay: DailyCount[];
  refundsInPeriod: RefundsInPeriod;
  lastPlaces: Record<'refunded' | 'stayed', LastPlace[]>;
  refunds: RefundRow[];
};

const EMPTY_FUNNEL: GroupFunnel = {
  people: 0,
  entered: 0,
  openedWelcome: 0,
  watchedWelcome: 0,
  openedAnyLesson: 0,
  watchedAnyLesson: 0,
  lastSeenOnSettings: 0,
};

const LAST_PLACES_SHOWN = 6;

function sumCounts(list: readonly { count: number }[]): number {
  return list.reduce((total, row) => total + row.count, 0);
}

/** O `db.execute` devolve as datas como texto; a consulta já manda no formato ISO, em UTC. */
function toDate(value: string | null): Date | null {
  return value === null ? null : new Date(value);
}

/**
 * As compras do SLL no período, uma linha por pessoa, com o grupo dela. Compras que liberam o
 * SLL junto com outra área (combos) também entram.
 */
function buyersCte(period: MetricsPeriod) {
  return sql`
    compras as (
      select p.transaction, p.user_id, p.active, p.purchased_at
      from hotmart_purchases p
      where p.purchased_at >= ${period.start.toISOString()}::timestamptz
        and p.purchased_at < ${period.end.toISOString()}::timestamptz
        and (exists (select 1 from hotmart_product_mappings m
                     where m.product_ucode = p.product_ucode and m.access = 'sll')
             or exists (select 1 from hotmart_product_ids i
                        where i.product_id = p.product_id and i.access = 'sll'))
    ),
    reembolsos as (
      select e.transaction,
             min(coalesce(e.event_created_at, e.received_at at time zone 'UTC')) as refunded_at,
             bool_or(e.event = 'PURCHASE_CHARGEBACK') as chargeback,
             min(e.product_name) as product
      from hotmart_events e
      where e.transaction in (select transaction from compras)
        and e.event in ('PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK')
      group by e.transaction
    ),
    pessoas as (
      select coalesce(c.user_id, c.transaction) as pessoa,
             c.user_id,
             case
               when bool_or(r.transaction is not null) then 'refunded'
               when bool_or(c.active) then 'stayed'
               else 'other'
             end as grupo
      from compras c
      left join reembolsos r on r.transaction = c.transaction
      group by coalesce(c.user_id, c.transaction), c.user_id
    ),
    boas_vindas as (
      select l.id
      from learning_lessons l
      join learning_modules m on m.id = l.module_id
      join learning_stages s on s.id = m.stage_id
      join learning_tracks t on t.id = s.track_id
      where t.kind = 'welcome' and l.slug = 'boas-vindas'
    ),
    aulas as (
      select pr.user_id,
             bool_or(pr.lesson_id in (select id from boas_vindas)) as abriu_bv,
             bool_or(pr.lesson_id in (select id from boas_vindas)
                     and (pr.completed_at is not null or pr.last_position_seconds > 30)) as assistiu_bv,
             bool_or(pr.completed_at is not null or pr.last_position_seconds > 30) as assistiu_alguma
      from learning_lesson_progress pr
      where pr.user_id in (select user_id from pessoas)
      group by pr.user_id
    )
  `;
}

async function getFunnels(period: MetricsPeriod) {
  const { rows } = await db.execute<{
    grupo: BuyerGroup;
    people: number;
    entered: number;
    opened_welcome: number;
    watched_welcome: number;
    opened_any_lesson: number;
    watched_any_lesson: number;
    last_seen_on_settings: number;
  }>(sql`
    with ${buyersCte(period)}
    select pe.grupo,
           count(*)::int as people,
           count(*) filter (where up.user_id is not null or a.user_id is not null)::int as entered,
           count(*) filter (where a.abriu_bv)::int as opened_welcome,
           count(*) filter (where a.assistiu_bv)::int as watched_welcome,
           count(a.user_id)::int as opened_any_lesson,
           count(*) filter (where a.assistiu_alguma)::int as watched_any_lesson,
           count(*) filter (where up.path = '/perfil')::int as last_seen_on_settings
    from pessoas pe
    left join user_presence up on up.user_id = pe.user_id
    left join aulas a on a.user_id = pe.user_id
    group by pe.grupo
  `);

  const groups: Record<BuyerGroup, GroupFunnel> = {
    refunded: { ...EMPTY_FUNNEL },
    stayed: { ...EMPTY_FUNNEL },
    other: { ...EMPTY_FUNNEL },
  };
  for (const row of rows) {
    groups[row.grupo] = {
      people: row.people,
      entered: row.entered,
      openedWelcome: row.opened_welcome,
      watchedWelcome: row.watched_welcome,
      openedAnyLesson: row.opened_any_lesson,
      watchedAnyLesson: row.watched_any_lesson,
      lastSeenOnSettings: row.last_seen_on_settings,
    };
  }

  const total = { ...EMPTY_FUNNEL };
  for (const funnel of Object.values(groups)) {
    for (const key of Object.keys(total) as (keyof GroupFunnel)[]) total[key] += funnel[key];
  }
  return { groups, total };
}

/**
 * Compras do período por dia e reembolsos pela data em que a Hotmart confirmou, de qualquer
 * compra do SLL. É a conta do painel da Hotmart: um reembolso de dezembro de quem comprou em
 * novembro entra em dezembro.
 */
async function getDailyCounts(period: MetricsPeriod) {
  const { rows } = await db.execute<{
    kind: 'purchase' | 'refund';
    day: string;
    earlier: boolean;
    count: number;
  }>(sql`
    with ${buyersCte(period)},
    reembolsos_no_periodo as (
      select e.transaction,
             min(coalesce(e.event_created_at, e.received_at at time zone 'UTC')) as refunded_at
      from hotmart_events e
      where e.event in ('PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK')
        and (exists (select 1 from hotmart_product_mappings m
                     where m.product_ucode = e.product_ucode and m.access = 'sll')
             or exists (select 1 from hotmart_product_ids i
                        where i.product_id = e.product_id and i.access = 'sll'))
      group by e.transaction
      having min(coalesce(e.event_created_at, e.received_at at time zone 'UTC'))
               >= ${period.start.toISOString()}::timestamptz
         and min(coalesce(e.event_created_at, e.received_at at time zone 'UTC'))
               < ${period.end.toISOString()}::timestamptz
    ),
    com_data_da_compra as (
      select r.refunded_at,
             coalesce(
               (select p.purchased_at from hotmart_purchases p where p.transaction = r.transaction),
               (select min(coalesce(e.ordered_at, e.event_created_at)) from hotmart_events e
                where e.transaction = r.transaction)
             ) as purchased_at
      from reembolsos_no_periodo r
    )
    select 'purchase' as kind,
           to_char(purchased_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as day,
           false as earlier,
           count(*)::int as count
    from compras
    group by 2
    union all
    select 'refund',
           to_char(refunded_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD'),
           coalesce(purchased_at < ${period.start.toISOString()}::timestamptz, false),
           count(*)::int
    from com_data_da_compra
    group by 2, 3
  `);

  const refundRows = rows.filter((row) => row.kind === 'refund');
  const refundsByDayMap = new Map<string, number>();
  for (const row of refundRows) {
    refundsByDayMap.set(row.day, (refundsByDayMap.get(row.day) ?? 0) + row.count);
  }

  return {
    purchasesByDay: fillDays(
      period.days,
      rows.filter((row) => row.kind === 'purchase'),
    ),
    refundsByDay: fillDays(
      period.days,
      [...refundsByDayMap].map(([day, count]) => ({ day, count })),
    ),
    refundsInPeriod: {
      total: sumCounts(refundRows),
      fromEarlierPurchases: sumCounts(refundRows.filter((row) => row.earlier)),
      fromPeriodPurchases: sumCounts(refundRows.filter((row) => !row.earlier)),
    },
  };
}

/** Onde cada pessoa estava na última vez que a plataforma a viu, somado por página. */
async function getLastPlaces(period: MetricsPeriod) {
  const { rows } = await db.execute<{ grupo: BuyerGroup; path: string | null }>(sql`
    with ${buyersCte(period)}
    select pe.grupo, up.path
    from pessoas pe
    left join user_presence up on up.user_id = pe.user_id
    where pe.grupo in ('refunded', 'stayed')
  `);

  const summarize = (grupo: 'refunded' | 'stayed'): LastPlace[] => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      if (row.grupo !== grupo) continue;
      const label = row.path === null ? 'Nunca entrou' : placeLabel(row.path);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const sorted = [...counts].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'));
    const shown = sorted.slice(0, LAST_PLACES_SHOWN);
    const rest = sorted.slice(LAST_PLACES_SHOWN).reduce((sum, [, count]) => sum + count, 0);
    const places = shown.map(([label, count]) => ({ label, count }));
    return rest > 0 ? [...places, { label: 'Outras páginas', count: rest }] : places;
  };

  return { refunded: summarize('refunded'), stayed: summarize('stayed') };
}

function placeLabel(path: string): string {
  const place = describePresence(path);
  return place.area && place.area !== place.page ? `${place.area}: ${place.page}` : place.page;
}

async function getRefunds(period: MetricsPeriod): Promise<RefundRow[]> {
  const { rows } = await db.execute<{
    transaction: string;
    user_id: string | null;
    name: string | null;
    product: string | null;
    chargeback: boolean;
    purchased_at: string | null;
    refunded_at: string | null;
    hours_to_refund: number | null;
    lessons_opened: number;
    lessons_watched: number;
    lessons_completed: number;
    answered_plan: boolean;
    store_phase: number | null;
    support_tickets: number;
    whatsapp_clicks: number;
    last_path: string | null;
    last_seen_at: string | null;
    mobile: boolean | null;
    has_device: boolean;
    lessons: RefundLesson[] | null;
  }>(sql`
    with ${buyersCte(period)},
    aulas_vistas as (
      select pr.user_id,
             count(*)::int as opened,
             count(*) filter (where pr.completed_at is not null or pr.last_position_seconds > 30)::int as watched,
             count(pr.completed_at)::int as completed,
             json_agg(json_build_object(
               'stage', s.title,
               'lesson', l.title,
               'completed', pr.completed_at is not null,
               'minutes', pr.last_position_seconds / 60
             ) order by pr.last_viewed_at) as lessons
      from learning_lesson_progress pr
      join learning_lessons l on l.id = pr.lesson_id
      join learning_modules m on m.id = l.module_id
      join learning_stages s on s.id = m.stage_id
      where pr.user_id in (select user_id from compras c join reembolsos r using (transaction))
      group by pr.user_id
    )
    select c.transaction,
           c.user_id,
           u.name,
           r.product,
           r.chargeback,
           to_char(c.purchased_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as purchased_at,
           to_char(r.refunded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as refunded_at,
           round(extract(epoch from r.refunded_at - c.purchased_at) / 3600)::int as hours_to_refund,
           coalesce(a.opened, 0) as lessons_opened,
           coalesce(a.watched, 0) as lessons_watched,
           coalesce(a.completed, 0) as lessons_completed,
           pi.user_id is not null as answered_plan,
           st.phase::int as store_phase,
           (select count(*)::int from support_tickets t where t.requester_id = c.user_id) as support_tickets,
           (select count(*)::int from support_whatsapp_clicks w where w.user_id = c.user_id) as whatsapp_clicks,
           up.path as last_path,
           to_char(up.last_seen_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as last_seen_at,
           (up.device ->> 'mobile')::boolean as mobile,
           up.device is not null as has_device,
           a.lessons
    from compras c
    join reembolsos r on r.transaction = c.transaction
    left join "user" u on u.id = c.user_id
    left join aulas_vistas a on a.user_id = c.user_id
    left join sll_plan_intake pi on pi.user_id = c.user_id
    left join stores st on st.user_id = c.user_id
    left join user_presence up on up.user_id = c.user_id
    order by r.refunded_at desc nulls last
  `);

  return rows.map((row) => ({
    transaction: row.transaction,
    userId: row.user_id,
    name: row.name,
    product: row.product,
    chargeback: row.chargeback,
    purchasedAt: toDate(row.purchased_at),
    refundedAt: toDate(row.refunded_at),
    hoursToRefund: row.hours_to_refund,
    lessonsOpened: row.lessons_opened,
    lessonsWatched: row.lessons_watched,
    lessonsCompleted: row.lessons_completed,
    answeredPlan: row.answered_plan,
    storePhase: row.store_phase,
    supportTickets: row.support_tickets,
    whatsappClicks: row.whatsapp_clicks,
    lastPlace: row.last_path === null ? null : placeLabel(row.last_path),
    lastSeenAt: toDate(row.last_seen_at),
    device: row.has_device ? (row.mobile ? 'celular' : 'computador') : null,
    lessons: row.lessons ?? [],
  }));
}

/** O período pedido no endereço (`?periodo=`), contado a partir de agora, e as métricas dele. */
export async function getSllMetrics(
  periodParam: unknown,
): Promise<SllMetrics & { period: MetricsPeriod }> {
  const period = resolveMetricsPeriod(periodParam, new Date());
  const [{ groups, total }, daily, lastPlaces, refunds] = await Promise.all([
    getFunnels(period),
    getDailyCounts(period),
    getLastPlaces(period),
    getRefunds(period),
  ]);
  return { period, groups, total, ...daily, lastPlaces, refunds };
}
