import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { formatWhatsapp, parseWhatsapp } from '@/features/loja-pronta/whatsapp';
import { cn } from '@/lib/utils';
import { interestLabels, type LeadInput } from '../model';
import { LeadBadge } from './lead-badge';

type Lead = Pick<LeadInput, 'name' | 'stage' | 'product' | 'source'> & {
  id: string;
  email: string | null;
  phone: string | null;
  nextContact: string | null;
  archivedAt: Date | null;
};
type LeadRow = { lead: Lead; ownerName: string | null };

const columnHeader = 'border-b border-border py-3 pe-4 text-start font-semibold';
const columnCell = 'border-b border-border py-3 pe-4 align-top wrap-anywhere';
const mobileLabel = 'text-sm font-semibold text-muted-foreground';
const detailsText = 'text-sm text-muted-foreground';
const nameLink =
  'text-body font-semibold text-link outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

function ContactChannels({ email, phone }: Pick<Lead, 'email' | 'phone'>) {
  const whatsapp = phone ? parseWhatsapp(phone) : undefined;

  return (
    <div
      className={cn('relative flex w-fit max-w-full flex-col gap-0.5 wrap-anywhere', detailsText)}
    >
      {email ? <span>{email}</span> : null}
      {phone ? (
        <span className="tabular-nums">{whatsapp ? formatWhatsapp(whatsapp) : phone}</span>
      ) : null}
    </div>
  );
}

function ContactStage({ lead }: { lead: Lead }) {
  return (
    <div className="flex flex-col gap-1.5">
      <LeadBadge stage={lead.stage} />
      <span className={detailsText}>{interestLabels[lead.product]}</span>
    </div>
  );
}

function ContactOrigin({ lead, ownerName }: LeadRow) {
  return (
    <div className="flex flex-col gap-1 wrap-anywhere">
      <span className="text-sm">{lead.source}</span>
      <span className={detailsText}>{ownerName ?? 'Sem responsável'}</span>
    </div>
  );
}

function ContactReturn({ lead, today }: { lead: Lead; today: string }) {
  if (!lead.nextContact) {
    return <span className={detailsText}>Sem retorno marcado</span>;
  }

  const pending = !lead.archivedAt && lead.stage !== 'won' && lead.stage !== 'lost';
  const isLate = pending && lead.nextContact < today;
  const isToday = pending && lead.nextContact === today;

  return (
    <div className="flex flex-col items-start gap-1">
      <time className={cn(detailsText, 'tabular-nums')} dateTime={lead.nextContact}>
        {lead.nextContact.split('-').toReversed().join('/')}
      </time>
      {isLate ? (
        <span className="rounded-full bg-destructive-soft px-2.5 py-0.5 text-sm font-medium text-destructive forced-colors:border forced-colors:border-[CanvasText]">
          Em atraso
        </span>
      ) : null}
      {isToday ? <span className="text-sm font-semibold text-link">Hoje</span> : null}
    </div>
  );
}

export function LeadDirectory({ rows, today }: { rows: LeadRow[]; today: string }) {
  return (
    <>
      <table className="hidden w-full table-fixed border-separate border-spacing-0 @min-[49rem]:table">
        <caption className="sr-only">Contatos encontrados e próximos retornos</caption>
        <colgroup>
          <col className="w-[34%]" />
          <col className="w-[22%]" />
          <col className="w-[25%]" />
          <col className="w-[19%]" />
        </colgroup>
        <thead className="sticky top-10 z-10 bg-card text-sm text-muted-foreground">
          <tr>
            <th className={columnHeader} scope="col">
              Contato
            </th>
            <th className={columnHeader} scope="col">
              Etapa e produto
            </th>
            <th className={columnHeader} scope="col">
              Origem e responsável
            </th>
            <th className={cn(columnHeader, 'pe-0')} scope="col">
              Próximo retorno
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ lead, ownerName }) => (
            <tr
              className="hover:bg-muted has-focus-visible:bg-muted last:[&>*]:border-b-0"
              key={lead.id}
            >
              <th className={cn(columnCell, 'relative text-start font-normal')} scope="row">
                <Link
                  className="block scroll-mt-24 text-body font-semibold text-link outline-none after:absolute after:inset-0 after:rounded-2xl hover:underline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
                  href={`/leads/${lead.id}`}
                >
                  {lead.name}
                </Link>
                <ContactChannels email={lead.email} phone={lead.phone} />
              </th>
              <td className={columnCell}>
                <ContactStage lead={lead} />
              </td>
              <td className={columnCell}>
                <ContactOrigin lead={lead} ownerName={ownerName} />
              </td>
              <td className={cn(columnCell, 'pe-0')}>
                <ContactReturn lead={lead} today={today} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="divide-y divide-border border-t border-border @min-[49rem]:hidden">
        {rows.map(({ lead, ownerName }) => (
          <li className="flex min-w-0 flex-col gap-3 py-4" key={lead.id}>
            <div className="flex flex-col gap-1">
              <Link
                className={cn(
                  nameLink,
                  '-mx-2 flex min-h-11 items-center justify-between gap-2 rounded-2xl px-2 wrap-anywhere hover:bg-muted',
                )}
                href={`/leads/${lead.id}`}
              >
                {lead.name}
                <ChevronRight aria-hidden="true" className="size-5 shrink-0 rtl:rotate-180" />
              </Link>
              <ContactChannels email={lead.email} phone={lead.phone} />
            </div>
            <dl className="grid min-w-0 grid-cols-2 gap-3 @min-[34rem]:grid-cols-3">
              <div className="flex min-w-0 flex-col gap-1.5">
                <dt className={mobileLabel}>Etapa e produto</dt>
                <dd>
                  <ContactStage lead={lead} />
                </dd>
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <dt className={mobileLabel}>Próximo retorno</dt>
                <dd>
                  <ContactReturn lead={lead} today={today} />
                </dd>
              </div>
              <div className="col-span-2 flex min-w-0 flex-col gap-1.5 @min-[34rem]:col-span-1">
                <dt className={mobileLabel}>Origem e responsável</dt>
                <dd>
                  <ContactOrigin lead={lead} ownerName={ownerName} />
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
