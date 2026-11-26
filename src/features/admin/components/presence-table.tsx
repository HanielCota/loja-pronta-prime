import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { DeviceClient, DeviceInfo } from '@/features/presence/device';
import { formatLastSeen, type PresencePlace } from '@/features/presence/presence';
import { DeviceLabel } from './device-label';
import { RowCellLink } from './row-cell-link';
import { cn } from '@/lib/utils';

export type PresenceRow = PresencePlace & {
  userId: string;
  name: string;
  email: string;
  lastSeenAt: Date;
  /** Título da aula aberta, quando ela está numa aula. */
  lessonTitle: string | null;
  /** O aparelho em palavras (null nos avisos de antes do aparelho existir). */
  device: DeviceInfo | null;
  /** O que o navegador contou (tela, idioma, fuso...), pros detalhes da conta. */
  deviceClient: DeviceClient;
};

/** Etiqueta da área (o texto diz qual; a cor só reforça). */
export function AreaTag({ area }: { area: string | null }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-3 py-0.5 text-sm font-medium whitespace-nowrap forced-colors:border forced-colors:border-[CanvasText]',
        area ? 'bg-primary-soft text-link' : 'bg-muted text-foreground',
      )}
    >
      {area ?? 'Outra página'}
    </span>
  );
}

/** "Onde": a página em palavras e, na aula, o título dela. */
function PresencePlaceText({ row }: { row: PresenceRow }) {
  return (
    <span className="flex min-w-0 flex-col wrap-anywhere">
      <span className="text-body">{row.page}</span>
      {row.lessonTitle ? (
        <span className="text-sm text-muted-foreground">{row.lessonTitle}</span>
      ) : null}
    </span>
  );
}

function PresenceSignal({ lastSeenAt, now }: { lastSeenAt: Date; now: Date }) {
  return (
    <time
      className="text-sm text-muted-foreground tabular-nums"
      dateTime={lastSeenAt.toISOString()}
    >
      {formatLastSeen(lastSeenAt, now)}
    </time>
  );
}

const headerCell = 'border-b border-border py-3 pe-4 text-start font-semibold';
const rowCell = 'relative border-b border-border py-4 pe-4 align-top';

/** Use the table wherever its columns fit and a labeled list in narrower spaces. */
export function PresenceTable({ rows, now }: { rows: PresenceRow[]; now: Date }) {
  return (
    <>
      <div className="hidden @min-[55rem]:block">
        <table className="w-full table-fixed border-separate border-spacing-0 text-start text-body">
          <caption className="sr-only">Pessoas online por conta, área e aparelho</caption>
          <colgroup>
            <col className="w-[26%]" />
            <col className="w-[19%]" />
            <col className="w-[23%]" />
            <col className="w-[20%]" />
            <col className="w-[12%]" />
          </colgroup>
          <thead className="sticky top-10 z-10 bg-card text-sm text-muted-foreground">
            <tr>
              <th className={headerCell} scope="col">
                Conta
              </th>
              <th className={cn(headerCell, 'ps-3')} scope="col">
                Área
              </th>
              <th className={headerCell} scope="col">
                Onde está
              </th>
              <th className={headerCell} scope="col">
                Aparelho
              </th>
              <th className={cn(headerCell, 'pe-0 text-end')} scope="col">
                Último sinal
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const href = `/admin/contas/${row.userId}`;

              return (
                <tr
                  className="hover:bg-muted has-[a:focus-visible]:bg-muted motion-safe:transition-colors motion-safe:duration-150 last:[&>*]:border-b-0"
                  key={row.userId}
                >
                  <th className={cn(rowCell, 'text-start font-normal wrap-anywhere')} scope="row">
                    <Link
                      className="block scroll-mt-24 font-semibold text-link outline-none after:absolute after:inset-0 after:rounded-2xl hover:underline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
                      href={href}
                    >
                      {row.name}
                    </Link>
                    <span className="block text-sm text-muted-foreground">{row.email}</span>
                  </th>
                  <td className={rowCell}>
                    <AreaTag area={row.area} />
                    <RowCellLink href={href} />
                  </td>
                  <td className={rowCell}>
                    <PresencePlaceText row={row} />
                    <RowCellLink href={href} />
                  </td>
                  <td className={rowCell}>
                    <DeviceLabel device={row.device} />
                    <RowCellLink href={href} />
                  </td>
                  <td className={cn(rowCell, 'pe-0 text-end')}>
                    <PresenceSignal lastSeenAt={row.lastSeenAt} now={now} />
                    <RowCellLink href={href} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-border border-t border-border @min-[55rem]:hidden">
        {rows.map((row) => (
          <li key={row.userId}>
            <Link
              className="-mx-2 grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-2xl px-2 py-4 outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              href={`/admin/contas/${row.userId}`}
            >
              <span className="flex min-w-0 flex-col gap-1 wrap-anywhere">
                <span className="text-body font-semibold text-link">{row.name}</span>
                <span className="text-sm text-muted-foreground">{row.email}</span>
              </span>
              <ChevronRight aria-hidden="true" className="size-5 text-muted-foreground" />
              <span className="col-span-2 flex flex-wrap items-center justify-between gap-2">
                <AreaTag area={row.area} />
                <span className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
                  <span>Último sinal</span>
                  <PresenceSignal lastSeenAt={row.lastSeenAt} now={now} />
                </span>
              </span>
              <dl className="col-span-2 grid min-w-0 gap-3 @min-[32rem]:grid-cols-2">
                <div>
                  <dt className="text-sm font-semibold text-muted-foreground">Onde está</dt>
                  <dd>
                    <PresencePlaceText row={row} />
                  </dd>
                </div>
                <div>
                  <dt className="text-sm font-semibold text-muted-foreground">Aparelho</dt>
                  <dd>
                    <DeviceLabel device={row.device} />
                  </dd>
                </div>
              </dl>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
