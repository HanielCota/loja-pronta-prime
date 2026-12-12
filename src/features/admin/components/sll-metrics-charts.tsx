import { AdminDisclosureSummary } from './admin-disclosure-summary';
import { cn } from '@/lib/utils';
import {
  dailyScale,
  formatPercent,
  percentOf,
  type DailyCount,
} from '@/features/admin/sll-metrics';

/**
 * Gráficos da tela de métricas, feitos só com HTML e os tokens da marca, sem biblioteca e sem
 * JavaScript. Cada barra tem o número escrito ao lado: a cor nunca é a única pista. Quem
 * reembolsou usa o tom de erro; quem ficou, o roxo.
 */

export type ChartTone = 'primary' | 'destructive';

const fillTone: Record<ChartTone, string> = {
  primary: 'bg-primary',
  destructive: 'bg-destructive',
};

const numberFormat = new Intl.NumberFormat('pt-BR');

function Bar({ percent, tone }: { percent: number | null; tone: ChartTone }) {
  const width = Math.max(0, Math.min(100, percent ?? 0));
  return (
    <div
      aria-hidden="true"
      className="h-3 w-full overflow-hidden rounded-full bg-muted forced-colors:border forced-colors:border-[CanvasText]"
    >
      <div
        className={cn(
          'h-full rounded-full forced-colors:bg-[CanvasText]',
          fillTone[tone],
          // Um traço mínimo mostra que existe algo, mesmo que pouco.
          width > 0 && 'min-w-1.5',
        )}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

export type BarListItem = { label: string; value: number };

/** Barras deitadas: cada linha é uma parte do total, com o número e a porcentagem. */
export function BarList({
  items,
  total,
  tone = 'primary',
}: {
  items: readonly BarListItem[];
  total: number;
  tone?: ChartTone;
}) {
  return (
    // Safari drops the list semantics when the list markers are hidden.
    // oxlint-disable-next-line jsx-a11y/no-redundant-roles
    <ol role="list" className="flex flex-col gap-4">
      {items.map(({ label, value }) => {
        const percent = percentOf(value, total);
        return (
          <li key={label} className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span className="text-body wrap-anywhere">{label}</span>
              <span className="text-body tabular-nums">
                <span className="font-semibold">{numberFormat.format(value)}</span>
                <span className="text-muted-foreground"> · {formatPercent(percent)}</span>
              </span>
            </div>
            <Bar percent={percent} tone={tone} />
          </li>
        );
      })}
    </ol>
  );
}

export type ComparisonRow = {
  label: string;
  refunded: { value: number; total: number };
  stayed: { value: number; total: number };
};

function ComparisonLine({
  name,
  tone,
  value,
  total,
}: {
  name: string;
  tone: ChartTone;
  value: number;
  total: number;
}) {
  const percent = percentOf(value, total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 @min-[34rem]:grid @min-[34rem]:grid-cols-[10rem_minmax(0,1fr)_10rem]">
      <span className="text-sm text-muted-foreground">{name}</span>
      <span className="text-sm tabular-nums @min-[34rem]:order-last @min-[34rem]:text-end">
        <span className="font-semibold text-foreground">{formatPercent(percent)}</span>
        <span className="text-muted-foreground">
          {' '}
          ({numberFormat.format(value)} de {numberFormat.format(total)})
        </span>
      </span>
      <Bar percent={percent} tone={tone} />
    </div>
  );
}

/** Para cada passo, a parte de quem reembolsou e a de quem ficou, cada uma no próprio grupo. */
export function ComparisonBars({ rows }: { rows: readonly ComparisonRow[] }) {
  return (
    <div className="@container flex flex-col gap-5">
      {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles */}
      <ol role="list" className="flex flex-col gap-5">
        {rows.map((row) => (
          <li key={row.label} className="flex min-w-0 flex-col gap-2">
            <span className="text-body font-semibold">{row.label}</span>
            <ComparisonLine name="Com reembolso" tone="destructive" {...row.refunded} />
            <ComparisonLine name="Sem reembolso confirmado" tone="primary" {...row.stayed} />
          </li>
        ))}
      </ol>
    </div>
  );
}

const shortDay = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'UTC',
});

const dailyCell = 'border-b border-border py-3 text-end whitespace-nowrap even:px-2';
const salesBar = 'bg-primary forced-colors:bg-[CanvasText]';
// Em intervalos longos, uma borda ocuparia mais espaço que a própria coluna.
const refundsBar =
  'bg-destructive forced-colors:bg-[Canvas] forced-colors:outline-1 forced-colors:-outline-offset-1 forced-colors:outline-dashed forced-colors:outline-[CanvasText]';

/** A altura das colunas tem o mesmo significado nos dois grupos, mesmo em dias sem vendas. */
export function DailyColumns({
  sales,
  refunds,
}: {
  sales: readonly DailyCount[];
  refunds: readonly DailyCount[];
}) {
  const dates = sales.map(({ day, count }, index) => ({
    day,
    label: shortDay.format(new Date(day + 'T12:00:00Z')),
    sold: count,
    refunded: refunds[index]?.count ?? 0,
  }));
  const ticks = dailyScale(Math.max(0, ...dates.map((row) => Math.max(row.sold, row.refunded))));
  const ceiling = ticks[0]!;
  return (
    <>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className={cn('size-3 shrink-0 rounded-sm', salesBar)} />
          Vendas
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className={cn('size-3 shrink-0 rounded-sm', refundsBar)} />
          Reembolsos
        </span>
      </div>
      <figure
        aria-hidden="true"
        className="grid min-h-48 grow grid-cols-[auto_minmax(0,1fr)] grid-rows-[1fr_auto] gap-x-3 gap-y-4 text-sm text-muted-foreground tabular-nums"
      >
        <div className="flex flex-col justify-between text-end leading-none">
          {ticks.map((tick) => (
            <span key={tick}>{numberFormat.format(tick)}</span>
          ))}
        </div>
        <div className="relative my-2">
          <div className="absolute inset-0 flex flex-col justify-between">
            {ticks.map((tick) => (
              <div key={tick} className="border-t border-border" />
            ))}
          </div>
          <div className="absolute inset-0 flex">
            {dates.map(({ day, label, sold, refunded }) => (
              <div
                key={day}
                className={cn(
                  'flex min-w-0 flex-1 items-end justify-center',
                  dates.length <= 30 && 'gap-px px-px',
                )}
                title={`${label} · Vendas ${numberFormat.format(sold)} · Reembolsos ${numberFormat.format(refunded)}`}
              >
                {[sold, refunded].map((count, index) => (
                  <div
                    key={index === 0 ? 'sales' : 'refunds'}
                    className={cn(
                      'w-2/5 max-w-6',
                      dates.length <= 30 && 'rounded-t-sm',
                      count > 0 && 'min-h-0.5',
                      index === 0 ? salesBar : refundsBar,
                      count === 0 && 'invisible',
                    )}
                    style={{ height: `${(count / ceiling) * 100}%` }}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
        <div
          className={cn(
            'col-start-2 flex flex-wrap gap-1 leading-none',
            dates.length === 1 ? 'justify-center' : 'justify-between',
          )}
        >
          <span>{dates[0]?.label}</span>
          {dates.length >= 5 && <span>{dates[Math.floor(dates.length / 2)]?.label}</span>}
          {dates.length > 1 && <span>{dates.at(-1)?.label}</span>}
        </div>
      </figure>
      <details className="group/admin-disclosure">
        <AdminDisclosureSummary>Ver números por dia</AdminDisclosureSummary>
        <section
          aria-label="Tabela de vendas e reembolsos por dia"
          // O foco permite rolar os dias pelo teclado sem depender do mouse.
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          className="@container max-h-80 overflow-auto rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <table className="w-full text-sm tabular-nums">
            <caption className="sr-only">Vendas e reembolsos confirmados por dia</caption>
            <thead className="sticky top-0 bg-card">
              <tr>
                <th scope="col" className={cn(dailyCell, 'text-start')}>
                  Dia
                </th>
                <th scope="col" className={dailyCell}>
                  Vendas
                </th>
                <th scope="col" className={dailyCell}>
                  <span className="@max-[14rem]:sr-only">Reembolsos</span>
                  <span aria-hidden="true" className="@min-[14rem]:hidden">
                    Reemb.
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {dates.map(({ day, label, sold, refunded }) => (
                <tr key={day}>
                  <th scope="row" className={cn(dailyCell, 'text-start font-normal')}>
                    <time dateTime={day}>{label}</time>
                  </th>
                  <td className={dailyCell}>{numberFormat.format(sold)}</td>
                  <td className={dailyCell}>{numberFormat.format(refunded)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </details>
    </>
  );
}
