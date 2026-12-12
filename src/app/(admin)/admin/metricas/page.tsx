import type { Metadata } from 'next';
import { CalendarDays } from 'lucide-react';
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
  sllChannelReport,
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
  const { channels, total: orders } = sllChannelReport(products.flatMap((row) => row.cohorts));
  const breakdown = [
    { label: 'Em aberto', count: orders.pending },
    { label: 'Já devolvidas', count: orders.returned },
    { label: 'Contestações', count: orders.chargebacks },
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
            className="grid w-full auto-rows-fr grid-cols-2 gap-2 @min-[36rem]:flex @min-[36rem]:w-auto @min-[36rem]:flex-wrap"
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
              Compras do Sistema Loja Lucrativa
            </h2>
            <p className="text-sm text-muted-foreground">{formatMetricsDates(firstDay, lastDay)}</p>
          </div>
          <div className="grid items-center gap-4 @min-[45rem]:grid-cols-[1fr_2fr]">
            <div className="flex flex-col gap-1 rounded-2xl bg-muted p-4 tabular-nums forced-colors:border">
              <h3 className="text-sm font-medium">Taxa com pedidos em aberto</h3>
              <p className="text-title-xl font-semibold">{formatPercent(orders.rate)}</p>
              <p className="text-body">
                {orders.purchases
                  ? `${numberFormat.format(orders.affected)} de ${numberFormat.format(orders.purchases)} ${orders.purchases === 1 ? 'compra' : 'compras'}`
                  : 'Sem compras para calcular a taxa.'}
              </p>
            </div>
            <dl className="grid gap-3 @min-[30rem]:grid-cols-3">
              {breakdown.map(({ label, count }) => (
                <div
                  key={label}
                  className="flex items-baseline justify-between gap-1 @min-[30rem]:flex-col"
                >
                  <dt className="text-body text-muted-foreground">{label}</dt>
                  <dd className="text-title font-semibold tabular-nums">
                    {numberFormat.format(count)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <ul className="divide-y divide-border border-y border-border">
            {channels.map((channel) => (
              <li
                key={channel.id}
                className="grid items-baseline gap-x-4 gap-y-1 py-3 @min-[44rem]:grid-cols-[13rem_1fr_auto]"
              >
                <h3 className="text-body font-semibold">
                  {channel.label}{' '}
                  <span className="text-sm font-normal text-muted-foreground">
                    · ID {channel.id}
                  </span>
                </h3>
                {channel.purchases ? (
                  <>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      {numberFormat.format(channel.pending)} em aberto ·{' '}
                      {numberFormat.format(channel.returned)}{' '}
                      {channel.returned === 1 ? 'devolvida' : 'devolvidas'} ·{' '}
                      {numberFormat.format(channel.chargebacks)}
                      {'\u00a0'}
                      {channel.chargebacks === 1 ? 'contestação' : 'contestações'}
                    </p>
                    <p className="text-body tabular-nums">
                      {numberFormat.format(channel.affected)} de{' '}
                      {numberFormat.format(channel.purchases)} ·{' '}
                      <strong>{formatPercent(channel.rate)}</strong>
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground @min-[44rem]:col-span-2">
                    Sem compras identificadas neste período.
                  </p>
                )}
                {channel.purchases > 0 && !channel.hasRequests && (
                  <p className="text-sm font-medium @min-[44rem]:col-span-3">
                    Nenhum aviso de solicitação para essas compras. Se houver pedidos em aberto,
                    confira o envio dos avisos na Hotmart.
                  </p>
                )}
              </li>
            ))}
          </ul>
          <p className="text-sm text-pretty text-muted-foreground">
            A taxa inclui pedidos em aberto, devoluções e contestações. Cada compra conta uma vez,
            mesmo se o pedido for confirmado depois.
          </p>
          <details className="group/admin-disclosure">
            <AdminDisclosureSummary>Como a taxa é calculada?</AdminDisclosureSummary>
            <p className="max-w-[75ch] text-body text-pretty text-muted-foreground">
              Selecionamos as compras desses dois IDs pela data da compra, no horário de Brasília.
              Usamos os avisos recebidos até agora, mesmo para produtos sem vínculo de acesso.
            </p>
            <p className="mt-2 max-w-[75ch] text-body text-pretty text-muted-foreground">
              Um pedido em aberto ainda não teve devolução confirmada. Compras sem data ou sem ID
              identificado ficam fora desta taxa.
            </p>
          </details>
        </section>
        <section aria-labelledby="metrics-confirmed" className={cn(adminCard, '@container gap-3')}>
          <h2 id="metrics-confirmed" className="text-headline font-semibold">
            Confirmações no período
          </h2>
          <p className="text-body tabular-nums">
            Vendas registradas · <strong>{numberFormat.format(sales)}</strong> · Reembolsos e
            contestações · <strong>{numberFormat.format(refundsInPeriod.total)}</strong>
          </p>
          <p className="text-sm text-muted-foreground">
            Aqui entram todos os produtos que liberam o SLL. As devoluções e contestações contam no
            dia da confirmação, inclusive para compras antigas. Pedidos em aberto ficam de fora.
          </p>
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
          {sales > 0 ? (
            <details className="group/admin-disclosure border-t border-border pt-1">
              <AdminDisclosureSummary>Comparar confirmações com vendas</AdminDisclosureSummary>
              <p className="text-body tabular-nums">
                {numberFormat.format(refundsInPeriod.total)} ÷ {numberFormat.format(sales)} ={' '}
                {formatPercent(percentOf(refundsInPeriod.total, sales))}. A taxa pode passar de 100%
                por incluir compras antigas.
              </p>
            </details>
          ) : (
            <p className="text-body text-muted-foreground">
              Sem vendas registradas para comparar. Escolha outro período.
            </p>
          )}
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
                <dl className="grid grid-cols-2 gap-x-3">
                  <div className="row-span-2 grid grid-rows-subgrid">
                    <dt className="text-sm text-muted-foreground">Pessoas</dt>
                    <dd className="text-title font-semibold tabular-nums">
                      {numberFormat.format(total.people)}
                    </dd>
                  </div>
                  <div className="row-span-2 grid grid-rows-subgrid">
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
                  Cada pessoa conta uma vez. Aqui só entram como reembolso as devoluções e
                  contestações já confirmadas, inclusive depois do período.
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
                  A lista mostra devoluções e contestações confirmadas de compras registradas que
                  liberam o SLL. Pedidos em aberto ficam fora da lista.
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
                  Sem reembolso confirmado · <strong>{people(stayed.people)}</strong>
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
                        {group === 'refunded' ? 'Com reembolso' : 'Sem reembolso confirmado'}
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
