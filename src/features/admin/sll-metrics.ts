/**
 * Contas puras da tela de métricas do SLL: o período escolhido, as porcentagens e os dias do
 * gráfico. As consultas ao banco ficam em `server/sll-metrics.ts`.
 */

export const SLL_METRICS_PATH = '/admin/metricas';

const TIME_ZONE = 'America/Sao_Paulo';
/** Brasília não tem horário de verão desde 2019: a meia-noite de lá é sempre 03:00 UTC. */
const SAO_PAULO_OFFSET = '-03:00';
const DAY_MS = 24 * 60 * 60 * 1000;

export const METRICS_PERIODS = [
  { key: 'mes', label: 'Este mês' },
  { key: '7d', label: 'Últimos 7 dias' },
  { key: '30d', label: 'Últimos 30 dias' },
  { key: 'mes-passado', label: 'Mês passado' },
] as const;

export type MetricsPeriodKey = (typeof METRICS_PERIODS)[number]['key'] | 'datas';

export type MetricsPeriod = {
  key: MetricsPeriodKey;
  label: string;
  /** Início do primeiro dia, à meia-noite de Brasília. */
  start: Date;
  /** Fim do período (agora, ou a meia-noite que fecha o mês passado). */
  end: Date;
  /** Dias de calendário do período, `AAAA-MM-DD`, do primeiro ao último. */
  days: string[];
};

export function saoPauloDate(date: Date): string {
  // en-CA escreve a data como AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function midnight(day: string): Date {
  return new Date(`${day}T00:00:00${SAO_PAULO_OFFSET}`);
}

function addDays(day: string, amount: number): string {
  return saoPauloDate(new Date(midnight(day).getTime() + amount * DAY_MS + 12 * 60 * 60 * 1000));
}

function daysBetween(first: string, last: string): string[] {
  const days: string[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) days.push(day);
  return days;
}

export function isMetricsPeriodKey(value: unknown): value is Exclude<MetricsPeriodKey, 'datas'> {
  return METRICS_PERIODS.some((period) => period.key === value);
}

function validDay(day: unknown): day is string {
  if (typeof day !== 'string' || !/^20(?:19|[2-9]\d)-\d{2}-\d{2}$/.test(day)) return false;
  const date = midnight(day);
  return Number.isFinite(date.getTime()) && saoPauloDate(date) === day;
}

/** As datas do formulário incluem o último dia. O SQL usa o início do dia seguinte. */
export function customMetricsPeriod(
  first: unknown,
  last: unknown,
  now: Date,
): MetricsPeriod | null {
  if (!validDay(first) || !validDay(last) || last < first || last > saoPauloDate(now)) return null;
  const start = midnight(first);
  const until = midnight(addDays(last, 1));
  // Limita a consulta detalhada e o número de colunas do gráfico diário.
  if (until.getTime() - start.getTime() > 92 * DAY_MS) return null;
  return {
    key: 'datas',
    label: 'Período escolhido',
    start,
    end: until > now ? now : until,
    days: daysBetween(first, last),
  };
}

/** O período pedido no endereço (`?periodo=`), ou "Este mês" quando vier vazio ou estranho. */
export function resolveMetricsPeriod(value: unknown, now: Date): MetricsPeriod {
  const key: MetricsPeriodKey = isMetricsPeriodKey(value) ? value : 'mes';
  const label = METRICS_PERIODS.find((period) => period.key === key)!.label;
  const today = saoPauloDate(now);
  const firstOfMonth = `${today.slice(0, 8)}01`;

  if (key === 'mes-passado') {
    const lastOfPrevious = addDays(firstOfMonth, -1);
    const first = `${lastOfPrevious.slice(0, 8)}01`;
    return {
      key,
      label,
      start: midnight(first),
      end: midnight(firstOfMonth),
      days: daysBetween(first, lastOfPrevious),
    };
  }

  const first = key === 'mes' ? firstOfMonth : addDays(today, key === '7d' ? -6 : -29);
  return { key, label, start: midnight(first), end: now, days: daysBetween(first, today) };
}

/** Porcentagem arredondada a uma casa; sem ninguém na base, não há porcentagem. */
export function percentOf(part: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((part / total) * 1000) / 10;
}

const percentFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

const dateRange = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: TIME_ZONE });

export function formatMetricsDates(first: string, last: string): string {
  return dateRange.formatRange(midnight(first), midnight(last));
}

/** Escala comum em números inteiros para comparar as duas séries sem distorcer a altura. */
export function dailyScale(maximum: number) {
  const intervals = Math.min(4, Math.max(1, maximum));
  const step = Math.max(1, Math.ceil(maximum / intervals));
  return Array.from({ length: intervals + 1 }, (_, index) => (intervals - index) * step);
}

export function formatPercent(value: number | null): string {
  return value === null ? '—' : `${percentFormat.format(value)}%`;
}

export type PurchaseCounts = {
  purchases: number;
  pending: number;
  returned: number;
  chargebacks: number;
};

export type ProductCohort = PurchaseCounts & { id: string | null; hasRequests: boolean };

// Referência para o relatório de vendas. Nunca define acesso, especialista ou recebimento de avisos.
export const SLL_CHANNELS = [
  { id: '8286737', label: 'Principal' },
  { id: '8383832', label: 'Comercial' },
] as const;

const reportProducts = new Map([
  ['8286737', 'Sistema Loja Lucrativa'],
  ['8383832', 'Sistema Loja Lucrativa · Comercial'],
  ['7243352', 'Loja Lucrativa + Bônus Exclusivos'],
  ['7243982', 'Loja Lucrativa + Bônus Exclusivos · Comercial'],
  ['4072309', 'Loja Pronta'],
  ['6102550', 'Loja Pronta 2.0'],
  ['5067486', 'Produto Venda Inteligente'],
  ['8885750', 'Mentoria Escala na Shopee'],
  ['8895636', 'Mentoria Escala na Shopee · Comercial'],
  ['3454404', 'MSL 2.0'],
  ['5398231', 'MSL 2.0 · Comercial'],
]);

export function reportProductName(id: string | null, fallback: string | null) {
  return (id && reportProducts.get(id)) || fallback || 'Nome não informado';
}

export function summarizePurchases(rows: readonly PurchaseCounts[]) {
  let purchases = 0;
  let pending = 0;
  let returned = 0;
  let chargebacks = 0;
  for (const row of rows) {
    purchases += row.purchases;
    pending += row.pending;
    returned += row.returned;
    chargebacks += row.chargebacks;
  }
  const affected = pending + returned + chargebacks;
  return {
    purchases,
    pending,
    returned,
    chargebacks,
    affected,
    rate: percentOf(affected, purchases),
  };
}

export function sllChannelReport(rows: readonly ProductCohort[]) {
  const channels = SLL_CHANNELS.map((channel) => {
    const orders = rows.filter((row) => row.id === channel.id);
    return {
      ...channel,
      ...summarizePurchases(orders),
      hasRequests: orders.some((row) => row.hasRequests),
    };
  });
  return { channels, total: summarizePurchases(channels) };
}

export type HotmartProductRow = {
  cohorts: ProductCohort[];
  code: string | null;
  ids: string[];
  name: string | null;
  areas: string[];
  received: boolean;
  conflicts: number;
  sales: number;
  refunds: number;
  earlier: number;
  unknown: number;
  unrecorded: number;
};

export type DailyCount = { day: string; count: number };

/** Põe zero nos dias sem nada, para o gráfico mostrar todos os dias do período. */
export function fillDays(days: readonly string[], rows: readonly DailyCount[]): DailyCount[] {
  const byDay = new Map(rows.map((row) => [row.day, row.count]));
  return days.map((day) => ({ day, count: byDay.get(day) ?? 0 }));
}

/** Tempo entre a compra e o reembolso, em palavras curtas ("5 horas", "3 dias"). */
export function describeRefundDelay(hours: number | null): string {
  if (hours === null) return 'sem data';
  if (hours < 1) return 'menos de 1 hora';
  if (hours < 48) return hours === 1 ? '1 hora' : `${Math.round(hours)} horas`;
  const days = Math.round(hours / 24);
  return `${days} dias`;
}

export type RefundLesson = {
  stage: string;
  lesson: string;
  completed: boolean;
  seconds: number;
};

export type RefundRow = {
  transaction: string;
  userId: string | null;
  name: string | null;
  product: string | null;
  chargeback: boolean;
  purchasedAt: Date | null;
  refundedAt: Date | null;
  hoursToRefund: number | null;
  lessonsOpened: number;
  lessonsWatched: number;
  lessonsCompleted: number;
  answeredPlan: boolean;
  storePhase: number | null;
  supportTickets: number;
  whatsappClicks: number;
  lastPlace: string | null;
  lastSeenAt: Date | null;
  device: 'celular' | 'computador' | null;
  lessons: RefundLesson[];
};

export function describeLessonProgress(lesson: Pick<RefundLesson, 'completed' | 'seconds'>) {
  if (lesson.completed) return 'concluiu';
  if (lesson.seconds <= 0) return 'só abriu';
  if (lesson.seconds < 60) return 'parou em ' + lesson.seconds + ' s';
  return 'parou em ' + Math.floor(lesson.seconds / 60) + ' min';
}
