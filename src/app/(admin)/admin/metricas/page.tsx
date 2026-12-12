import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminPage } from '@/features/admin/components/admin-shell';
import {
  BarList,
  ComparisonBars,
  DailyColumns,
  formatDay,
} from '@/features/admin/components/sll-metrics-charts';
import { RefundTable } from '@/features/admin/components/sll-refund-table';
import { requireAdmin } from '@/features/admin/server/access';
import { getSllMetrics } from '@/features/admin/server/sll-metrics';
import {
  METRICS_PERIODS,
  SLL_METRICS_PATH,
  formatPercent,
  percentOf,
} from '@/features/admin/sll-metrics';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Métricas do SLL · Administração' };

const numberFormat = new Intl.NumberFormat('pt-BR');
const metricTile =
  'flex min-w-0 flex-col gap-1 rounded-2xl bg-muted p-3 sm:p-4 forced-colors:border forced-colors:border-[CanvasText]';
const tableCell = 'border-b border-border px-3 py-2 text-start';

function people(count: number): string {
  return count === 1 ? '1 pessoa' : `${numberFormat.format(count)} pessoas`;
}

/** Quem comprou o SLL, se entrou, se viu as aulas e como foi o caminho de quem reembolsou. */
export default async function AdminSllMetricsPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string }>;
}) {
  await requireAdmin(SLL_METRICS_PATH);
  const { periodo } = await searchParams;
  const {
    period,
    groups,
    total,
    purchasesByDay,
    refundsByDay,
    refundsInPeriod,
    lastPlaces,
    refunds,
  } = await getSllMetrics(periodo);
  const refunded = groups.refunded;
  const stayed = groups.stayed;
  const sales = purchasesByDay.reduce((sum, day) => sum + day.count, 0);

  const refundTiles = [
    {
      label: 'Reembolsos feitos',
      value: numberFormat.format(refundsInPeriod.total),
      note: null,
    },
    {
      label: 'Sobre as vendas do período',
      value: formatPercent(percentOf(refundsInPeriod.total, sales)),
      note: `${numberFormat.format(refundsInPeriod.total)} de ${numberFormat.format(sales)} vendas`,
    },
    {
      label: 'De compras de antes',
      value: numberFormat.format(refundsInPeriod.fromEarlierPurchases),
      note: `compras de antes de ${formatDay(period.days[0]!, 'long')}`,
    },
    {
      label: 'De compras do período',
      value: numberFormat.format(refundsInPeriod.fromPeriodPurchases),
      note: null,
    },
  ];

  const summary = [
    { label: 'Compraram', value: numberFormat.format(total.people), note: null },
    {
      label: 'Entraram na área',
      value: formatPercent(percentOf(total.entered, total.people)),
      note: people(total.entered),
    },
    {
      label: 'Assistiram a boas-vindas',
      value: formatPercent(percentOf(total.watchedWelcome, total.people)),
      note: people(total.watchedWelcome),
    },
    {
      label: 'Compraram e já reembolsaram',
      value: formatPercent(percentOf(refunded.people, total.people)),
      note: people(refunded.people),
    },
  ];

  const funnel = [
    { label: 'Compraram', value: total.people },
    { label: 'Entraram na área', value: total.entered },
    { label: 'Abriram a aula de boas-vindas', value: total.openedWelcome },
    { label: 'Assistiram a aula de boas-vindas', value: total.watchedWelcome },
    { label: 'Abriram alguma aula', value: total.openedAnyLesson },
    { label: 'Assistiram alguma aula', value: total.watchedAnyLesson },
  ];

  const comparison = (
    [
      ['Entraram na área', 'entered'],
      ['Assistiram a boas-vindas', 'watchedWelcome'],
      ['Assistiram alguma aula', 'watchedAnyLesson'],
      ['Saíram por último em Ajustes da conta', 'lastSeenOnSettings'],
    ] as const
  ).map(([label, key]) => ({
    label,
    refunded: { value: refunded[key], total: refunded.people },
    stayed: { value: stayed[key], total: stayed.people },
  }));

  return (
    <AdminPage
      title="Métricas do SLL"
      intro="Veja quem comprou o SLL, se entrou, se assistiu às aulas e como foi o caminho de quem pediu reembolso."
    >
      <nav aria-label="Período" className="flex flex-wrap gap-2">
        {METRICS_PERIODS.map(({ key, label }) => (
          <Button
            key={key}
            asChild
            className="w-auto px-4"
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

      <section aria-labelledby="metrics-summary" className={cn(adminCard, '@container gap-4')}>
        <h2 id="metrics-summary" className="text-headline font-semibold text-balance">
          {period.label}: {formatDay(period.days[0]!, 'long')} a{' '}
          {formatDay(period.days.at(-1)!, 'long')}
        </h2>
        <dl className="grid grid-cols-2 gap-3 @min-[44rem]:grid-cols-4">
          {summary.map(({ label, value, note }) => (
            <div key={label} className={metricTile}>
              <dt className="text-sm wrap-anywhere text-muted-foreground">{label}</dt>
              <dd className="flex flex-col">
                <span className="text-title-lg font-semibold tabular-nums">{value}</span>
                {note ? (
                  <span className="text-sm text-muted-foreground tabular-nums">{note}</span>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-pretty text-muted-foreground">
          Conta cada pessoa uma vez, pelas compras do SLL feitas no período (combos com o SLL
          entram). &quot;Assistiu&quot; é passar de 30 segundos no vídeo ou concluir a aula.
          Reembolso é o que a Hotmart já confirmou: o pedido ainda em análise na Hotmart não chega
          aqui, e a pessoa aparece em &quot;Ficaram&quot;. Porcentagens sobre quem comprou. Horários
          de Brasília.
        </p>
      </section>

      <section
        aria-labelledby="metrics-refunds-period"
        className={cn(adminCard, '@container gap-4')}
      >
        <div className="flex flex-col gap-1">
          <h2 id="metrics-refunds-period" className="text-headline font-semibold">
            Reembolsos feitos no período
          </h2>
          <p className="text-sm text-pretty text-muted-foreground">
            Todo reembolso que a Hotmart confirmou nestes dias, de qualquer compra do SLL, mesmo de
            quem comprou antes. É a conta do painel da Hotmart.
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-3 @min-[44rem]:grid-cols-4">
          {refundTiles.map(({ label, value, note }) => (
            <div key={label} className={metricTile}>
              <dt className="text-sm wrap-anywhere text-muted-foreground">{label}</dt>
              <dd className="flex flex-col">
                <span className="text-title-lg font-semibold tabular-nums">{value}</span>
                {note ? (
                  <span className="text-sm text-muted-foreground tabular-nums">{note}</span>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-pretty text-muted-foreground">
          A porcentagem divide os reembolsos feitos no período pelas vendas do período, como a
          Hotmart faz. Por isso ela costuma ser maior que a de &quot;Compraram e já
          reembolsaram&quot;, que olha só quem comprou nestes dias. O pedido de reembolso ainda em
          análise não chega à plataforma.
        </p>
      </section>

      {total.people === 0 ? (
        <p className={cn(adminCard, 'text-body text-muted-foreground')}>
          Nenhuma compra do SLL neste período.
        </p>
      ) : (
        <>
          <section aria-labelledby="metrics-funnel" className={cn(adminCard, 'gap-5')}>
            <div className="flex flex-col gap-1">
              <h2 id="metrics-funnel" className="text-headline font-semibold">
                Da compra até a aula
              </h2>
              <p className="text-sm text-muted-foreground">
                Quantas das {people(total.people)} que compraram chegaram em cada passo.
              </p>
            </div>
            <BarList items={funnel} total={total.people} />
          </section>

          <section aria-labelledby="metrics-comparison" className={cn(adminCard, 'gap-5')}>
            <div className="flex flex-col gap-1">
              <h2 id="metrics-comparison" className="text-headline font-semibold">
                Quem reembolsou e quem ficou
              </h2>
              <p className="text-sm text-muted-foreground">
                Cada grupo comparado com ele mesmo: {people(refunded.people)} reembolsaram e{' '}
                {people(stayed.people)} ficaram.
              </p>
            </div>
            {refunded.people === 0 ? (
              <p className="rounded-2xl bg-muted p-4 text-body text-muted-foreground">
                Nenhum reembolso neste período.
              </p>
            ) : (
              <ComparisonBars rows={comparison} />
            )}
          </section>

          <section aria-labelledby="metrics-daily" className={cn(adminCard, '@container gap-5')}>
            <h2 id="metrics-daily" className="text-headline font-semibold">
              Dia a dia
            </h2>
            <div className="grid gap-6 @min-[48rem]:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-2">
                <h3 className="text-body font-semibold">
                  Compras{' '}
                  <span className="font-normal text-muted-foreground tabular-nums">
                    ({numberFormat.format(purchasesByDay.reduce((sum, d) => sum + d.count, 0))})
                  </span>
                </h3>
                <DailyColumns days={purchasesByDay} tone="primary" unit={['compra', 'compras']} />
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <h3 className="text-body font-semibold">
                  Reembolsos{' '}
                  <span className="font-normal text-muted-foreground tabular-nums">
                    ({numberFormat.format(refundsByDay.reduce((sum, d) => sum + d.count, 0))})
                  </span>
                </h3>
                <DailyColumns
                  days={refundsByDay}
                  tone="destructive"
                  unit={['reembolso', 'reembolsos']}
                />
              </div>
            </div>
            <details className="group/details rounded-2xl bg-muted p-3 sm:p-4 forced-colors:border forced-colors:border-[CanvasText]">
              <summary className="flex min-h-11 cursor-pointer items-center rounded-xl text-body font-semibold outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                Ver dia a dia em tabela
              </summary>
              <div className="mt-3 max-h-96 overflow-auto rounded-xl bg-card">
                <table className="w-full text-body tabular-nums">
                  <thead>
                    <tr>
                      <th scope="col" className={cn(tableCell, 'sticky top-0 bg-card')}>
                        Dia
                      </th>
                      <th scope="col" className={cn(tableCell, 'sticky top-0 bg-card text-end')}>
                        Compras
                      </th>
                      <th scope="col" className={cn(tableCell, 'sticky top-0 bg-card text-end')}>
                        Reembolsos
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchasesByDay.map(({ day, count }, index) => (
                      <tr key={day}>
                        <th scope="row" className={cn(tableCell, 'font-normal')}>
                          {formatDay(day, 'long')}
                        </th>
                        <td className={cn(tableCell, 'text-end')}>{numberFormat.format(count)}</td>
                        <td className={cn(tableCell, 'text-end')}>
                          {numberFormat.format(refundsByDay[index]?.count ?? 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <p className="text-sm text-muted-foreground">
              Reembolsos contados no dia em que a Hotmart confirmou, de qualquer compra do SLL.
            </p>
          </section>

          <section
            aria-labelledby="metrics-last-place"
            className={cn(adminCard, '@container gap-5')}
          >
            <div className="flex flex-col gap-1">
              <h2 id="metrics-last-place" className="text-headline font-semibold">
                Onde estavam na última vez
              </h2>
              <p className="text-sm text-muted-foreground">
                A última página em que a plataforma viu cada pessoa.
              </p>
            </div>
            <div className="grid gap-8 @min-[48rem]:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-4">
                <h3 className="text-body font-semibold">Reembolsaram</h3>
                {lastPlaces.refunded.length ? (
                  <BarList
                    items={lastPlaces.refunded.map(({ label, count }) => ({ label, value: count }))}
                    total={refunded.people}
                    tone="destructive"
                  />
                ) : (
                  <p className="text-body text-muted-foreground">Ninguém neste período.</p>
                )}
              </div>
              <div className="flex min-w-0 flex-col gap-4">
                <h3 className="text-body font-semibold">Ficaram</h3>
                {lastPlaces.stayed.length ? (
                  <BarList
                    items={lastPlaces.stayed.map(({ label, count }) => ({ label, value: count }))}
                    total={stayed.people}
                  />
                ) : (
                  <p className="text-body text-muted-foreground">Ninguém neste período.</p>
                )}
              </div>
            </div>
          </section>

          <section aria-labelledby="metrics-refunds" className={cn(adminCard, '@container gap-4')}>
            <div className="flex flex-col gap-1">
              <h2 id="metrics-refunds" className="text-headline font-semibold">
                Cada reembolso
              </h2>
              <p className="text-sm text-muted-foreground">
                Do mais recente para o mais antigo, com o que a pessoa fez antes de pedir.
              </p>
            </div>
            {refunds.length ? (
              <RefundTable refunds={refunds} />
            ) : (
              <p className="rounded-2xl bg-muted p-4 text-body text-muted-foreground">
                Nenhum reembolso neste período.
              </p>
            )}
          </section>
        </>
      )}
    </AdminPage>
  );
}
