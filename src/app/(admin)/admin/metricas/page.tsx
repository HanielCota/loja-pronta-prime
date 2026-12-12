import type { Metadata } from 'next';
import { CalendarDays, ShoppingBag, Percent, RotateCcw } from 'lucide-react';
import { AdminDisclosureSummary } from '@/features/admin/components/admin-disclosure-summary';
import Link from 'next/link';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { HotmartProductReport } from '@/features/admin/components/hotmart-product-report';
import { Button } from '@/components/ui/button';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminPage } from '@/features/admin/components/admin-shell';
import {
  BarList,
  ComparisonBars,
  DailyColumns,
} from '@/features/admin/components/sll-metrics-charts';
import { RefundTable } from '@/features/admin/components/sll-refund-table';
import { requireAdmin } from '@/features/admin/server/access';
import { getSllMetrics, getMetricsSelection } from '@/features/admin/server/sll-metrics';
import {
  METRICS_PERIODS,
  SLL_METRICS_PATH,
  formatMetricsDates,
  formatPercent,
  percentOf,
} from '@/features/admin/sll-metrics';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Métricas do SLL · Administração' };

const numberFormat = new Intl.NumberFormat('pt-BR');
function people(count: number): string {
  return count === 1 ? '1 pessoa' : `${numberFormat.format(count)} pessoas`;
}

/** Quem comprou o SLL, se entrou, se viu as aulas e como foi o caminho de quem reembolsou. */
export default async function AdminSllMetricsPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; inicio?: string; fim?: string }>;
}) {
  await requireAdmin(SLL_METRICS_PATH);
  const { periodo, inicio, fim } = await searchParams;
  const { period, invalid, today } = getMetricsSelection(periodo, inicio, fim);
  const {
    products,
    groups,
    total,
    purchasesByDay,
    refundsByDay,
    refundsInPeriod,
    lastPlaces,
    refunds,
  } = await getSllMetrics(period);
  const refunded = groups.refunded;
  const stayed = groups.stayed;
  const sales = purchasesByDay.reduce((sum, day) => sum + day.count, 0);

  const firstDay = period.days[0]!;
  const lastDay = period.days.at(-1)!;
  const summary = [
    { label: 'Vendas', value: numberFormat.format(sales), Icon: ShoppingBag },
    { label: 'Reembolsos', value: numberFormat.format(refundsInPeriod.total), Icon: RotateCcw },
    {
      label: 'Taxa de reembolso',
      value: formatPercent(percentOf(refundsInPeriod.total, sales)),
      Icon: Percent,
    },
  ];
  const activity = [
    { label: 'Entraram na plataforma', value: total.entered },
    { label: 'Abriram alguma aula', value: total.openedAnyLesson },
    { label: 'Assistiram a alguma aula', value: total.watchedAnyLesson },
    { label: 'Abriram a aula de boas-vindas', value: total.openedWelcome },
    { label: 'Assistiram à aula de boas-vindas', value: total.watchedWelcome },
  ];
  const comparison = (
    [
      ['Entraram na plataforma', 'entered'],
      ['Assistiram à aula de boas-vindas', 'watchedWelcome'],
      ['Assistiram a alguma aula', 'watchedAnyLesson'],
      ['Viram Ajustes da conta por último', 'lastSeenOnSettings'],
    ] as const
  ).map(([label, key]) => ({
    label,
    refunded: { value: refunded[key], total: refunded.people },
    stayed: { value: stayed[key], total: stayed.people },
  }));

  return (
    <AdminPage title="Métricas do SLL">
      <div className="@container flex min-w-0 flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <nav
            aria-label="Período"
            className="grid w-full grid-cols-2 gap-2 @min-[36rem]:flex @min-[36rem]:w-auto @min-[36rem]:flex-wrap"
          >
            {METRICS_PERIODS.map(({ key, label }) => (
              <Button
                key={key}
                asChild
                className="px-2 @min-[36rem]:w-auto @min-[36rem]:px-4"
                variant={period.key === key ? 'default' : 'soft'}
              >
                <Link
                  href={key === 'mes' ? SLL_METRICS_PATH : `${SLL_METRICS_PATH}?periodo=${key}`}
                  prefetch={false}
                  aria-current={period.key === key ? 'page' : undefined}
                >
                  {label}
                </Link>
              </Button>
            ))}
          </nav>
          <details
            key={`${firstDay}-${lastDay}-${invalid}`}
            open={invalid}
            className="group/admin-disclosure w-full open:basis-full @min-[50rem]:w-auto"
          >
            <AdminDisclosureSummary icon={CalendarDays}>Escolher datas</AdminDisclosureSummary>
            <form
              key={`${period.key}-${firstDay}-${lastDay}`}
              action={SLL_METRICS_PATH}
              method="get"
              aria-label="Escolher datas"
              className="grid gap-3 pt-3 @min-[36rem]:grid-cols-[1fr_1fr_auto] @min-[36rem]:items-center"
            >
              <div className="min-w-0">
                <FloatingLabelInput
                  id="inicio"
                  name="inicio"
                  label="Data inicial"
                  type="date"
                  required
                  max={today}
                  defaultValue={typeof inicio === 'string' ? inicio : firstDay}
                  aria-invalid={invalid}
                  aria-describedby="dates-help"
                />
              </div>
              <div className="min-w-0">
                <FloatingLabelInput
                  id="fim"
                  name="fim"
                  label="Data final"
                  type="date"
                  required
                  max={today}
                  defaultValue={typeof fim === 'string' ? fim : lastDay}
                  aria-invalid={invalid}
                  aria-describedby="dates-help"
                />
              </div>
              <Button type="submit" variant="default" className="w-auto">
                Aplicar datas
              </Button>
              <p
                id="dates-help"
                className={cn(
                  'text-sm @min-[36rem]:col-span-3',
                  invalid ? 'text-destructive' : 'text-muted-foreground',
                )}
              >
                {invalid
                  ? 'Confira a ordem das datas e escolha até 92 dias, sem passar de hoje. O resumo mostra o intervalo indicado abaixo.'
                  : 'Escolha até 92 dias, incluindo a data inicial e a final. Horário de Brasília.'}
              </p>
            </form>
          </details>
        </div>
        <section aria-labelledby="metrics-summary" className={cn(adminCard, '@container gap-4')}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="metrics-summary" className="text-headline font-semibold">
              Resumo do período
            </h2>
            <p className="text-sm text-muted-foreground">{formatMetricsDates(firstDay, lastDay)}</p>
          </div>
          <dl className="grid grid-cols-2 gap-3 @min-[39rem]:grid-cols-3">
            {summary.map(({ label, value, Icon }) => (
              <div
                key={label}
                className="flex min-w-0 flex-col justify-between gap-2 rounded-2xl bg-muted p-3 last:col-span-2 @min-[39rem]:p-5 @min-[39rem]:last:col-span-1 forced-colors:border forced-colors:border-[CanvasText]"
              >
                <dt className="flex items-center gap-2 text-sm font-medium wrap-anywhere text-muted-foreground">
                  <Icon aria-hidden="true" className="hidden size-5 shrink-0 @min-[25rem]:block" />
                  {label}
                </dt>
                <dd className="text-title-lg font-semibold wrap-anywhere tabular-nums @min-[39rem]:text-title-xl">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {refundsInPeriod.total > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-body font-semibold">Origem dos reembolsos</h3>
              <dl className="grid gap-x-8 gap-y-2 text-body @min-[34rem]:flex @min-[34rem]:flex-wrap">
                {[
                  { label: 'Compras do período', count: refundsInPeriod.fromPeriodPurchases },
                  { label: 'Compras anteriores', count: refundsInPeriod.fromEarlierPurchases },
                  ...(refundsInPeriod.unknown
                    ? [{ label: 'Sem data válida', count: refundsInPeriod.unknown }]
                    : []),
                ].map(({ label, count }) => (
                  <div key={label} className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="font-semibold tabular-nums">{numberFormat.format(count)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          {sales === 0 && (
            <p className="text-body text-muted-foreground">
              {refundsInPeriod.total
                ? 'Não houve vendas para calcular a taxa. Os reembolsos confirmados continuam no total.'
                : 'Nenhuma venda ou reembolso do SLL nesses dias. Escolha outro período para consultar.'}
            </p>
          )}
          <details className="group/admin-disclosure border-t border-border pt-1">
            <AdminDisclosureSummary>Como a taxa é calculada?</AdminDisclosureSummary>
            {sales > 0 && (
              <p className="mb-2 text-body font-semibold tabular-nums">
                {numberFormat.format(refundsInPeriod.total)}{' '}
                {refundsInPeriod.total === 1 ? 'reembolso' : 'reembolsos'} ÷{' '}
                {numberFormat.format(sales)} {sales === 1 ? 'venda' : 'vendas'} ={' '}
                {formatPercent(percentOf(refundsInPeriod.total, sales))}
              </p>
            )}
            <p className="max-w-[75ch] text-body text-pretty text-muted-foreground">
              Dividimos os reembolsos confirmados pelas vendas do mesmo período. A compra pode ter
              ocorrido antes. Por isso, a taxa pode passar de 100%.
            </p>
            <p className="mt-2 max-w-[75ch] text-body text-pretty text-muted-foreground">
              Cada transação conta uma vez, na primeira confirmação de reembolso ou contestação do
              pagamento. Pedidos em análise ficam de fora. As datas seguem o horário de Brasília.
            </p>
          </details>
        </section>

        {(sales > 0 || refundsInPeriod.total > 0) && (
          <div
            className={cn(
              'grid gap-5 has-[[open]]:items-start',
              total.people > 0 && '@min-[57rem]:grid-cols-2',
            )}
          >
            <section aria-labelledby="metrics-daily" className={cn(adminCard, 'gap-4')}>
              <h2 id="metrics-daily" className="text-headline font-semibold text-balance">
                Vendas e reembolsos por dia
              </h2>
              <DailyColumns sales={purchasesByDay} refunds={refundsByDay} />
            </section>
            {total.people > 0 && (
              <section aria-labelledby="metrics-activity" className={cn(adminCard, 'gap-4')}>
                <h2 id="metrics-activity" className="text-headline font-semibold">
                  Quem comprou no período
                </h2>
                <dl className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-sm text-muted-foreground">Pessoas</dt>
                    <dd className="text-title font-semibold tabular-nums">
                      {numberFormat.format(total.people)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted-foreground">Com reembolso</dt>
                    <dd className="flex flex-wrap items-baseline gap-x-2 text-title font-semibold tabular-nums">
                      {numberFormat.format(refunded.people)}{' '}
                      <span className="text-sm font-medium text-muted-foreground">
                        ({formatPercent(percentOf(refunded.people, total.people))})
                      </span>
                    </dd>
                  </div>
                </dl>
                <p className="text-sm text-pretty text-muted-foreground">
                  Cada pessoa conta uma vez. Aqui entram os reembolsos dessas compras, mesmo os
                  confirmados depois do período.
                </p>
                <BarList items={activity.slice(0, 3)} total={total.people} />
                <details className="group/admin-disclosure">
                  <AdminDisclosureSummary>Ver detalhes das aulas</AdminDisclosureSummary>
                  <div className="flex flex-col gap-3 pt-2">
                    <BarList items={activity.slice(3)} total={total.people} />
                    <p className="text-sm text-muted-foreground">
                      A aula conta como assistida quando a pessoa passa de 30 segundos de vídeo ou
                      conclui a aula. A atividade inclui todo o histórico disponível.
                    </p>
                  </div>
                </details>
              </section>
            )}
          </div>
        )}
        <HotmartProductReport products={products} />
        {total.people > 0 && (
          <>
            <section
              aria-labelledby="metrics-refunds"
              className={cn(adminCard, '@container gap-4')}
            >
              <div className="flex flex-col gap-1">
                <h2 id="metrics-refunds" className="text-headline font-semibold text-balance">
                  Compras do período já reembolsadas ({numberFormat.format(refunds.length)})
                </h2>
                <p className="text-sm text-muted-foreground">
                  A lista considera a data da compra. O resumo no topo considera a data do
                  reembolso.
                </p>
              </div>
              {refunds.length ? (
                <RefundTable refunds={refunds} />
              ) : (
                <p className="text-body text-muted-foreground">
                  Nenhuma dessas compras teve reembolso confirmado.
                </p>
              )}
            </section>
            <section
              aria-labelledby="metrics-comparison"
              className={cn(adminCard, '@container gap-3')}
            >
              <h2 id="metrics-comparison" className="text-headline font-semibold">
                Atividade por grupo
              </h2>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-body">
                <span>
                  Com reembolso · <strong>{people(refunded.people)}</strong>
                </span>
                <span>
                  Sem reembolso · <strong>{people(stayed.people)}</strong>
                </span>
                {groups.other.people > 0 && (
                  <span>Apenas compras inativas · {people(groups.other.people)}</span>
                )}
              </div>
              {refunded.people > 0 && stayed.people > 0 && (
                <details className="group/admin-disclosure border-t border-border">
                  <AdminDisclosureSummary>Comparar acessos e aulas</AdminDisclosureSummary>
                  <p className="mb-4 text-sm text-muted-foreground">
                    As porcentagens usam o total de pessoas de cada grupo.
                  </p>
                  <ComparisonBars rows={comparison} />
                </details>
              )}
              <details className="group/admin-disclosure border-t border-border">
                <AdminDisclosureSummary>Ver a última página acessada</AdminDisclosureSummary>
                <div className="grid gap-8 pt-3 @min-[44rem]:grid-cols-2">
                  {(['refunded', 'stayed'] as const).map((group) => (
                    <div className="flex min-w-0 flex-col gap-4" key={group}>
                      <h3 className="text-body font-semibold">
                        {group === 'refunded' ? 'Com reembolso' : 'Sem reembolso'}
                      </h3>
                      {lastPlaces[group].length ? (
                        <BarList
                          items={lastPlaces[group].map(({ label, count }) => ({
                            label,
                            value: count,
                          }))}
                          total={groups[group].people}
                          tone={group === 'refunded' ? 'destructive' : 'primary'}
                        />
                      ) : (
                        <p className="text-body text-muted-foreground">
                          Nenhuma pessoa neste grupo.
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </details>
            </section>
          </>
        )}
      </div>
    </AdminPage>
  );
}
