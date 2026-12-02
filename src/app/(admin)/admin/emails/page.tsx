import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { requireAdmin } from '@/features/admin/server/access';
import {
  getEmailActivity,
  type EmailActivityCursor,
  type EmailActivityError,
} from '@/features/admin/server/email-activity';
import { statusBadge } from '@/features/member/components/area-shell';
import { getParam, type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'E-mails · Administração' };

const path = '/admin/emails';
const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});
const numberFormat = new Intl.NumberFormat('pt-BR');

const metrics = [
  { key: 'sent', label: 'Enviados' },
  { key: 'delivered', label: 'Entregues' },
  { key: 'bounced', label: 'Devolvidos' },
  { key: 'failed', label: 'Falhas no envio' },
] as const;

const eventLabels: Readonly<Record<string, string>> = {
  sent: 'Enviado',
  delivered: 'Entregue',
  delivery_delayed: 'Entrega atrasada',
  bounced: 'Devolvido',
  complained: 'Marcado como spam',
  failed: 'Falha no envio',
  suppressed: 'Envio bloqueado',
  opened: 'Aberto',
  clicked: 'Link clicado',
  scheduled: 'Agendado',
  canceled: 'Cancelado',
  queued: 'Na fila',
};

const providerErrors: Readonly<Record<EmailActivityError, string>> = {
  access:
    'A Resend recusou o acesso. A chave precisa ter acesso completo para consultar os envios.',
  busy: 'A Resend recebeu muitas consultas. Tente novamente em instantes.',
  unavailable: 'Não foi possível consultar a Resend agora. Tente novamente em instantes.',
};

function readCursor(params: SearchParams): EmailActivityCursor | undefined {
  const after = getParam(params.antes);
  const before = getParam(params.depois);
  const id = z.uuid().safeParse(after ?? before);

  if (!id.success || (after && before)) {
    return undefined;
  }

  return { direction: after ? 'after' : 'before', id: id.data };
}

type Activity = Extract<Awaited<ReturnType<typeof getEmailActivity>>, { configured: true }>;
type HistoryPage = Extract<Activity['history'], { status: 'ok' }>['data'];

function EmailMetrics({ result }: { result: Activity['metrics'] }) {
  return (
    <section aria-labelledby="email-metrics" className={cn(adminCard, '@container gap-4')}>
      <h2 id="email-metrics" className="text-headline font-semibold">
        Últimos 7 dias
      </h2>
      {result.status === 'ok' ? (
        <dl className="grid grid-cols-2 gap-3 @min-[40rem]:grid-cols-4">
          {metrics.map(({ key, label }) => (
            <div
              key={key}
              className="flex min-w-0 flex-col gap-1 rounded-2xl bg-muted p-3 sm:p-4 forced-colors:border forced-colors:border-[CanvasText]"
            >
              <dt className="text-sm wrap-anywhere text-muted-foreground">{label}</dt>
              <dd className="text-headline font-semibold tabular-nums">
                {numberFormat.format(result.data.totals[key])}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-body text-muted-foreground">{providerErrors[result.status]}</p>
      )}
    </section>
  );
}

function EmailStatus({ event }: { event: string }) {
  const label = Object.hasOwn(eventLabels, event) ? eventLabels[event] : 'Sem atualização';
  const delivered = event === 'delivered' || event === 'opened' || event === 'clicked';
  const failed =
    event === 'failed' || event === 'bounced' || event === 'suppressed' || event === 'complained';

  return (
    <span
      className={cn(
        statusBadge,
        delivered && 'bg-progress/10 text-progress-text',
        failed && 'bg-destructive-soft text-destructive',
      )}
    >
      {label}
    </span>
  );
}

function EmailTimestamp({ date }: { date: Date }) {
  return (
    <time dateTime={date.toISOString()} className="text-sm text-muted-foreground tabular-nums">
      {dateFormat.format(date)}
    </time>
  );
}

function EmailHistoryEntries({ entries }: { entries: HistoryPage['data'] }) {
  return (
    <>
      {/* Safari drops the list semantics when the list markers are hidden. */}
      {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles */}
      <ol role="list" className="divide-y divide-border border-t border-border @min-[40rem]:hidden">
        {entries.map((email) => (
          <li key={email.id} className="flex min-w-0 flex-col gap-2 py-4 last:pb-0">
            <p className="text-body font-semibold wrap-anywhere">
              {email.to.join(', ') || 'Destinatário não informado'}
            </p>
            <p className="text-body wrap-anywhere">{email.subject || 'Sem assunto'}</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <EmailStatus event={email.last_event ?? ''} />
              <EmailTimestamp date={email.created_at} />
            </div>
          </li>
        ))}
      </ol>

      <table className="hidden w-full @min-[40rem]:table">
        <caption className="sr-only">
          Destinatários, assuntos, situações e horários dos e-mails
        </caption>
        <thead className="bg-muted text-sm text-muted-foreground">
          <tr>
            <th scope="col" className="rounded-s-xl px-3 py-2 text-start font-medium">
              Destinatário
            </th>
            <th scope="col" className="px-3 py-2 text-start font-medium">
              Assunto
            </th>
            <th scope="col" className="px-3 py-2 text-start font-medium">
              Situação
            </th>
            <th scope="col" className="rounded-e-xl px-3 py-2 text-start font-medium">
              Registrado em
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {entries.map((email) => (
            <tr key={email.id} className="align-top">
              <td className="p-3 text-body font-semibold wrap-anywhere">
                {email.to.join(', ') || 'Não informado'}
              </td>
              <td className="p-3 text-body wrap-anywhere">{email.subject || 'Sem assunto'}</td>
              <td className="p-3">
                <EmailStatus event={email.last_event ?? ''} />
              </td>
              <td className="p-3">
                <EmailTimestamp date={email.created_at} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function EmailHistory({
  history,
  cursor,
}: {
  history: Activity['history'];
  cursor: EmailActivityCursor | undefined;
}) {
  const entries = history.status === 'ok' ? history.data.data : [];
  const first = entries.at(0);
  const last = entries.at(-1);
  const hasMore = history.status === 'ok' && history.data.has_more;
  const showNewer =
    first && (cursor?.direction === 'after' || (cursor?.direction === 'before' && hasMore));
  const showOlder = last && (cursor?.direction === 'before' || hasMore);

  return (
    <section aria-labelledby="email-history" className={cn(adminCard, '@container gap-4')}>
      <div className="flex flex-col gap-1">
        <h2 id="email-history" className="scroll-mt-10 text-headline font-semibold">
          Histórico de envios
        </h2>
        <p className="text-sm text-muted-foreground">
          Horários de Brasília. A situação mostra a última atualização da Resend.
        </p>
      </div>

      {entries.length ? (
        <EmailHistoryEntries entries={entries} />
      ) : (
        <p className="rounded-2xl bg-muted p-4 text-body text-muted-foreground">
          {history.status !== 'ok'
            ? providerErrors[history.status]
            : 'Nenhum e-mail encontrado nesta página.'}
        </p>
      )}

      {showNewer || showOlder || (cursor && !first) ? (
        <nav aria-label="Páginas do histórico de e-mails" className="flex flex-wrap gap-3">
          {showNewer ? (
            <Button asChild className="w-auto" variant="soft">
              <Link href={`${path}?depois=${first.id}#email-history`} prefetch={false}>
                Mais recentes
              </Link>
            </Button>
          ) : null}
          {showOlder ? (
            <Button asChild className="w-auto" variant="soft">
              <Link href={`${path}?antes=${last.id}#email-history`} prefetch={false}>
                Mais antigos
              </Link>
            </Button>
          ) : null}
          {cursor && !first ? (
            <Button asChild className="w-auto" variant="soft">
              <Link href={`${path}#email-history`} prefetch={false}>
                Voltar ao início do histórico
              </Link>
            </Button>
          ) : null}
        </nav>
      ) : null}
    </section>
  );
}

export default async function EmailActivityPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireAdmin(path);

  const cursor = readCursor(await searchParams);
  const activity = await getEmailActivity(cursor);

  return (
    <AdminPage
      title="E-mails"
      intro="Acompanhe os envios e as entregas da conta conectada à Resend."
    >
      {activity.configured ? (
        <>
          <EmailMetrics result={activity.metrics} />
          <EmailHistory history={activity.history} cursor={cursor} />
        </>
      ) : (
        <section aria-labelledby="email-connection" className={cn(adminCard, 'gap-2')}>
          <h2 id="email-connection" className="text-headline font-semibold">
            Conexão com a Resend pendente
          </h2>
          <p className="text-body text-muted-foreground">
            Os totais e o histórico aparecem quando a chave de consulta estiver configurada no
            servidor.
          </p>
        </section>
      )}
    </AdminPage>
  );
}
