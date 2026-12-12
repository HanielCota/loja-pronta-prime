import Link from 'next/link';
import { describeRefundDelay, type RefundRow } from '@/features/admin/sll-metrics';
import { statusBadge } from '@/features/member/components/area-shell';
import { cn } from '@/lib/utils';

/**
 * Os reembolsos da tela de métricas: uma tabela onde as colunas cabem e uma lista com rótulos
 * nos espaços estreitos, como em "Online agora". A lista de aulas de cada pessoa abre por um
 * `<details>`, que funciona sem JavaScript.
 */

const numberFormat = new Intl.NumberFormat('pt-BR');
const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

const headerCell = 'border-b border-border py-3 pe-4 text-start font-semibold';
const rowCell = 'border-b border-border py-4 pe-4 align-top';
const nameLink =
  'rounded-sm font-semibold text-link outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const disclosureSummary =
  'flex min-h-11 cursor-pointer items-center rounded-xl text-sm font-semibold text-link outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

function count(value: number, singular: string, plural: string): string {
  return `${numberFormat.format(value)} ${value === 1 ? singular : plural}`;
}

function Timestamp({ date }: { date: Date | null }) {
  if (!date) return <>sem data</>;
  return (
    <time dateTime={date.toISOString()} className="tabular-nums">
      {dateFormat.format(date)}
    </time>
  );
}

function PersonName({ refund }: { refund: RefundRow }) {
  if (!refund.userId) return <>Compra sem conta na plataforma</>;
  return (
    <Link href={`/admin/contas/${refund.userId}`} className={nameLink}>
      {refund.name || 'Conta sem nome'}
    </Link>
  );
}

function refundDelay(refund: RefundRow): string {
  return `${refund.chargeback ? 'Chargeback' : 'Reembolso'} em ${describeRefundDelay(refund.hoursToRefund)}`;
}

function lessonDetail(refund: RefundRow): string {
  return [
    count(refund.lessonsWatched, 'assistida', 'assistidas'),
    count(refund.lessonsCompleted, 'concluída', 'concluídas'),
  ].join(' · ');
}

function supportText(refund: RefundRow): string {
  const parts = [
    refund.supportTickets > 0 && count(refund.supportTickets, 'chamado', 'chamados'),
    refund.whatsappClicks > 0 &&
      count(refund.whatsappClicks, 'clique no WhatsApp', 'cliques no WhatsApp'),
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Não';
}

function deviceText(refund: RefundRow): string | null {
  if (refund.device === 'celular') return 'Celular';
  if (refund.device === 'computador') return 'Computador';
  return null;
}

/** As aulas que a pessoa abriu, da mais antiga para a mais recente, num `<details>`. */
function LessonsDisclosure({ refund, label }: { refund: RefundRow; label: string }) {
  if (refund.lessons.length === 0) return null;
  return (
    <details className="group/details">
      <summary className={disclosureSummary}>{label}</summary>
      <ol className="mt-1 flex list-decimal flex-col gap-2 ps-5 text-sm">
        {refund.lessons.map((lesson, index) => (
          <li key={`${index}-${lesson.lesson}`} className="wrap-anywhere">
            {lesson.lesson}{' '}
            <span className="text-muted-foreground">
              (
              {lesson.completed
                ? 'concluiu'
                : lesson.minutes > 0
                  ? `parou em ${lesson.minutes} min`
                  : 'só abriu'}
              )
            </span>
            <span className="block text-muted-foreground">{lesson.stage}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

function LessonsCell({ refund }: { refund: RefundRow }) {
  if (refund.lessonsOpened === 0) return <>Nenhuma aula</>;
  return (
    <div className="flex flex-col">
      <span className="tabular-nums">{count(refund.lessonsOpened, 'aberta', 'abertas')}</span>
      <span className="text-sm text-muted-foreground tabular-nums">{lessonDetail(refund)}</span>
      <LessonsDisclosure refund={refund} label="Ver aulas" />
    </div>
  );
}

function LastPlaceCell({ refund }: { refund: RefundRow }) {
  if (!refund.lastPlace) return <>Nunca entrou</>;
  const device = deviceText(refund);
  return (
    <div className="flex flex-col wrap-anywhere">
      <span>{refund.lastPlace}</span>
      <span className="text-sm text-muted-foreground">
        {refund.lastSeenAt ? <Timestamp date={refund.lastSeenAt} /> : null}
        {refund.lastSeenAt && device ? ' · ' : null}
        {device}
      </span>
    </div>
  );
}

function RefundsTable({ refunds }: { refunds: readonly RefundRow[] }) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 text-start text-body">
      <caption className="sr-only">
        Reembolsos do período, do mais recente para o mais antigo
      </caption>
      <colgroup>
        <col className="w-[17%]" />
        <col className="w-[11%]" />
        <col className="w-[13%]" />
        <col className="w-[18%]" />
        <col className="w-[8%]" />
        <col className="w-[17%]" />
        <col className="w-[7%]" />
        <col className="w-[9%]" />
      </colgroup>
      <thead className="sticky top-10 z-10 bg-card text-sm text-muted-foreground">
        <tr>
          <th className={headerCell} scope="col">
            Pessoa
          </th>
          <th className={headerCell} scope="col">
            Comprou
          </th>
          <th className={headerCell} scope="col">
            Reembolso
          </th>
          <th className={headerCell} scope="col">
            Aulas
          </th>
          <th className={headerCell} scope="col">
            Plano inicial
          </th>
          <th className={headerCell} scope="col">
            Último lugar
          </th>
          <th className={headerCell} scope="col">
            Pediu ajuda
          </th>
          <th className={cn(headerCell, 'pe-0')} scope="col">
            Transação
          </th>
        </tr>
      </thead>
      <tbody>
        {refunds.map((refund) => (
          <tr key={refund.transaction} className="last:[&>*]:border-b-0">
            <th className={cn(rowCell, 'text-start font-normal wrap-anywhere')} scope="row">
              <PersonName refund={refund} />
              {refund.product ? (
                <span className="block text-sm text-muted-foreground">{refund.product}</span>
              ) : null}
            </th>
            <td className={rowCell}>
              <Timestamp date={refund.purchasedAt} />
            </td>
            <td className={rowCell}>
              <div className="flex flex-col">
                <Timestamp date={refund.refundedAt} />
                <span className="text-sm text-destructive">{refundDelay(refund)}</span>
              </div>
            </td>
            <td className={rowCell}>
              <LessonsCell refund={refund} />
            </td>
            <td className={rowCell}>{refund.answeredPlan ? 'Sim' : 'Não'}</td>
            <td className={rowCell}>
              <LastPlaceCell refund={refund} />
            </td>
            <td className={cn(rowCell, 'wrap-anywhere')}>{supportText(refund)}</td>
            <td className={cn(rowCell, 'pe-0 font-mono text-sm wrap-anywhere')}>
              {refund.transaction}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RefundCard({ refund }: { refund: RefundRow }) {
  const device = deviceText(refund);
  return (
    <li className="flex min-w-0 flex-col gap-3 py-4">
      <div className="flex flex-col gap-2">
        <p className="text-body wrap-anywhere">
          <PersonName refund={refund} />
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {refund.product ? <span className={statusBadge}>{refund.product}</span> : null}
          <span
            className={cn(statusBadge, 'border-transparent bg-destructive-soft text-destructive')}
          >
            {refundDelay(refund)}
          </span>
        </div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body">
        <dt className="text-muted-foreground">Comprou</dt>
        <dd>
          <Timestamp date={refund.purchasedAt} />
        </dd>
        <dt className="text-muted-foreground">Reembolso</dt>
        <dd>
          <Timestamp date={refund.refundedAt} />
        </dd>
        <dt className="text-muted-foreground">Aulas</dt>
        <dd className="tabular-nums">
          {refund.lessonsOpened === 0
            ? 'Nenhuma aula'
            : `${count(refund.lessonsOpened, 'aberta', 'abertas')} · ${lessonDetail(refund)}`}
        </dd>
        <dt className="text-muted-foreground">Plano inicial</dt>
        <dd>{refund.answeredPlan ? 'Sim' : 'Não'}</dd>
        <dt className="text-muted-foreground">Último lugar</dt>
        <dd className="wrap-anywhere">
          {refund.lastPlace ?? 'Nunca entrou'}
          {device ? <span className="text-muted-foreground"> · {device}</span> : null}
        </dd>
        <dt className="text-muted-foreground">Pediu ajuda</dt>
        <dd>{supportText(refund)}</dd>
        <dt className="text-muted-foreground">Transação</dt>
        <dd className="font-mono text-sm wrap-anywhere">{refund.transaction}</dd>
      </dl>
      <LessonsDisclosure refund={refund} label={`Ver as ${refund.lessons.length} aulas`} />
    </li>
  );
}

/** Use a tabela onde as colunas cabem e a lista com rótulos nos espaços mais estreitos. */
export function RefundTable({ refunds }: { refunds: readonly RefundRow[] }) {
  return (
    <>
      <div className="hidden @min-[56rem]:block">
        <RefundsTable refunds={refunds} />
      </div>
      {/* Safari drops the list semantics when the list markers are hidden. */}
      {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles */}
      <ol role="list" className="divide-y divide-border border-t border-border @min-[56rem]:hidden">
        {refunds.map((refund) => (
          <RefundCard key={refund.transaction} refund={refund} />
        ))}
      </ol>
    </>
  );
}
