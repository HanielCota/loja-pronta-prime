import { cn } from '@/lib/utils';
import { formatPercent, percentOf, type DailyCount } from '@/features/admin/sll-metrics';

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
    <div className="grid grid-cols-[minmax(0,7.5rem)_1fr] items-center gap-x-3 gap-y-1 @min-[34rem]:grid-cols-[9rem_1fr_9rem]">
      <span className="text-sm text-muted-foreground">{name}</span>
      <Bar percent={percent} tone={tone} />
      <span className="col-start-2 text-sm tabular-nums @min-[34rem]:col-start-3 @min-[34rem]:text-end">
        <span className="font-semibold text-foreground">{formatPercent(percent)}</span>
        <span className="text-muted-foreground">
          {' '}
          ({numberFormat.format(value)} de {numberFormat.format(total)})
        </span>
      </span>
    </div>
  );
}

/** Para cada passo, a parte de quem reembolsou e a de quem ficou, cada uma no próprio grupo. */
export function ComparisonBars({ rows }: { rows: readonly ComparisonRow[] }) {
  return (
    <div className="@container flex flex-col gap-5">
      <ul aria-label="Legenda" className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <li className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="size-3 rounded-full bg-destructive forced-colors:bg-[CanvasText]"
          />
          Reembolsaram
        </li>
        <li className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="size-3 rounded-full bg-primary forced-colors:bg-[CanvasText]"
          />
          Ficaram
        </li>
      </ul>
      {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles */}
      <ol role="list" className="flex flex-col gap-5">
        {rows.map((row) => (
          <li key={row.label} className="flex min-w-0 flex-col gap-2">
            <span className="text-body font-semibold">{row.label}</span>
            <ComparisonLine name="Reembolsaram" tone="destructive" {...row.refunded} />
            <ComparisonLine name="Ficaram" tone="primary" {...row.stayed} />
          </li>
        ))}
      </ol>
    </div>
  );
}

const shortDay = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'numeric',
  timeZone: 'UTC',
});
const longDay = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

export function formatDay(day: string, style: 'short' | 'long' = 'short'): string {
  const date = new Date(`${day}T12:00:00Z`);
  return (style === 'short' ? shortDay : longDay).format(date);
}

/**
 * Colunas por dia. O desenho é só visual (fica fora do leitor de tela): os números exatos
 * estão na tabela "Ver dia a dia", logo abaixo dos gráficos.
 */
export function DailyColumns({
  days,
  tone,
  unit,
}: {
  days: readonly DailyCount[];
  tone: ChartTone;
  unit: [singular: string, plural: string];
}) {
  const max = Math.max(0, ...days.map((day) => day.count));
  const first = days[0];
  const last = days.at(-1);

  return (
    <figure aria-hidden="true" className="flex flex-col gap-2">
      <div className="relative flex h-36 items-end gap-0.5 border-b border-border pt-6">
        <span className="absolute top-0 left-0 text-sm text-muted-foreground tabular-nums">
          {max > 0 ? `Maior dia: ${numberFormat.format(max)}` : 'Nenhum no período'}
        </span>
        {days.map(({ day, count }) => (
          <div
            key={day}
            className="flex h-full min-w-0 flex-1 items-end"
            title={`${formatDay(day, 'long')}: ${numberFormat.format(count)} ${count === 1 ? unit[0] : unit[1]}`}
          >
            {count > 0 ? (
              <div
                className={cn(
                  'min-h-1 w-full rounded-t-[4px] forced-colors:bg-[CanvasText]',
                  fillTone[tone],
                )}
                style={{ height: `${(count / max) * 100}%` }}
              />
            ) : null}
          </div>
        ))}
      </div>
      {first && last ? (
        <div className="flex justify-between text-sm text-muted-foreground tabular-nums">
          <span>{formatDay(first.day)}</span>
          {first.day !== last.day ? <span>{formatDay(last.day)}</span> : null}
        </div>
      ) : null}
    </figure>
  );
}
