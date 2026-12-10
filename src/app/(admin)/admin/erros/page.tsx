import type { Metadata } from 'next';
import { Check, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { requireAdmin } from '@/features/admin/server/access';
import { ERRORS_PATH } from '@/features/errors/paths';
import { ERROR_RETENTION_DAYS, errorKindLabels, errorSourceLabels } from '@/features/errors/report';
import { reopenAppError, resolveAppError } from '@/features/errors/server/actions';
import { getAppErrors, type AppErrorRow } from '@/features/errors/server/queries';
import { statusBadge } from '@/features/member/components/area-shell';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Erros · Administração' };

const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});
const numberFormat = new Intl.NumberFormat('pt-BR');

function times(count: number): string {
  return count === 1 ? '1 vez' : `${numberFormat.format(count)} vezes`;
}

function Timestamp({ date }: { date: Date }) {
  return (
    <time dateTime={date.toISOString()} className="tabular-nums">
      {dateFormat.format(date)}
    </time>
  );
}

function ErrorEntry({ error }: { error: AppErrorRow }) {
  const resolved = error.resolvedAt !== null;

  return (
    <li className="flex min-w-0 flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-2">
        <p className="text-body font-semibold wrap-anywhere">
          {error.name}: {error.message}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span className={statusBadge}>{errorSourceLabels[error.source]}</span>
          <span className={statusBadge}>
            {errorKindLabels[error.kind] ?? errorKindLabels.other}
          </span>
          <span
            className={cn(
              statusBadge,
              !resolved && 'border-transparent bg-destructive-soft text-destructive',
            )}
          >
            {times(error.occurrences)}
          </span>
        </div>
      </div>

      <dl className="grid gap-x-6 gap-y-1 text-body sm:grid-cols-[auto_1fr]">
        <dt className="text-muted-foreground">Página</dt>
        <dd className="font-mono wrap-anywhere">{error.route}</dd>
        <dt className="text-muted-foreground">Última vez</dt>
        <dd>
          <Timestamp date={error.lastSeenAt} />
        </dd>
        <dt className="text-muted-foreground">Primeira vez</dt>
        <dd>
          <Timestamp date={error.firstSeenAt} />
        </dd>
        {error.resolvedAt ? (
          <>
            <dt className="text-muted-foreground">Resolvido em</dt>
            <dd>
              <Timestamp date={error.resolvedAt} />
            </dd>
          </>
        ) : null}
      </dl>

      <details className="group/details rounded-2xl bg-muted p-3 sm:p-4 forced-colors:border forced-colors:border-[CanvasText]">
        <summary className="flex min-h-11 cursor-pointer items-center rounded-xl text-body font-semibold outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          Detalhes técnicos
        </summary>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-body sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-foreground">Último endereço</dt>
          <dd className="font-mono wrap-anywhere">
            {error.method ? `${error.method} ` : ''}
            {error.lastPath}
          </dd>
          {error.lastDigest ? (
            <>
              <dt className="text-muted-foreground">Código do erro</dt>
              <dd className="font-mono wrap-anywhere">{error.lastDigest}</dd>
            </>
          ) : null}
        </dl>
        {error.stack ? (
          <pre className="mt-3 max-h-80 overflow-auto rounded-xl bg-card p-3 font-mono text-sm wrap-anywhere whitespace-pre-wrap">
            {error.stack}
          </pre>
        ) : (
          <p className="mt-3 text-body text-muted-foreground">Sem a pilha de chamadas.</p>
        )}
      </details>

      <form action={resolved ? reopenAppError : resolveAppError}>
        <input type="hidden" name="fingerprint" value={error.fingerprint} />
        <Button type="submit" variant="soft" className="w-auto">
          {resolved ? (
            <RotateCcw aria-hidden="true" className="size-5" />
          ) : (
            <Check aria-hidden="true" className="size-5" />
          )}
          {resolved ? 'Reabrir' : 'Marcar como resolvido'}
        </Button>
      </form>
    </li>
  );
}

function ErrorList({ errors }: { errors: readonly AppErrorRow[] }) {
  return (
    // Safari drops the list semantics when the list markers are hidden.
    // oxlint-disable-next-line jsx-a11y/no-redundant-roles
    <ol role="list" className="divide-y divide-border">
      {errors.map((error) => (
        <ErrorEntry key={error.fingerprint} error={error} />
      ))}
    </ol>
  );
}

/** Os erros da plataforma, agrupados, pra ver se algo está quebrando e onde. */
export default async function AdminErrorsPage() {
  await requireAdmin(ERRORS_PATH);
  const { open, resolved, totals, openLimit } = await getAppErrors();

  const metrics = [
    { label: 'Em aberto', value: totals.open },
    { label: 'Nas últimas 24 horas', value: totals.lastDay },
    { label: 'Resolvidos', value: totals.resolved },
  ];

  return (
    <AdminPage
      title="Erros"
      intro="Veja os erros que aconteceram na plataforma, no servidor e nas telas."
    >
      <section aria-labelledby="errors-summary" className={cn(adminCard, '@container gap-4')}>
        <h2 id="errors-summary" className="text-headline font-semibold">
          Resumo
        </h2>
        <dl className="grid grid-cols-2 gap-3 @min-[36rem]:grid-cols-3">
          {metrics.map(({ label, value }) => (
            <div
              key={label}
              className="flex min-w-0 flex-col gap-1 rounded-2xl bg-muted p-3 sm:p-4 forced-colors:border forced-colors:border-[CanvasText]"
            >
              <dt className="text-sm wrap-anywhere text-muted-foreground">{label}</dt>
              <dd className="text-headline font-semibold tabular-nums">
                {numberFormat.format(value)}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-muted-foreground">
          O mesmo erro na mesma página aparece uma vez só, com quantas vezes aconteceu. Fica
          guardado só o endereço da página, nunca quem estava usando, exceto nos erros da loja
          automática, que mostram o e-mail da aluna para o suporte achar a conta. Erros sem
          ocorrência há {ERROR_RETENTION_DAYS} dias saem da lista. Horários de Brasília.
        </p>
      </section>

      <section aria-labelledby="errors-open" className={cn(adminCard, 'gap-4')}>
        <div className="flex flex-col gap-1">
          <h2 id="errors-open" className="text-headline font-semibold">
            Em aberto
          </h2>
          {totals.open > openLimit ? (
            <p className="text-sm text-muted-foreground">
              Mostrando os {openLimit} mais recentes de {numberFormat.format(totals.open)}.
            </p>
          ) : null}
        </div>
        {open.length ? (
          <ErrorList errors={open} />
        ) : (
          <p className="rounded-2xl bg-muted p-4 text-body text-muted-foreground">
            Nenhum erro em aberto.
          </p>
        )}
      </section>

      {resolved.length ? (
        <section aria-labelledby="errors-resolved" className={adminCard}>
          <details className="group/resolved">
            <summary className="flex min-h-11 cursor-pointer items-center rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <h2 id="errors-resolved" className="text-headline font-semibold">
                Resolvidos recentemente
              </h2>
            </summary>
            <p className="mt-1 mb-4 text-sm text-muted-foreground">
              Se um destes voltar a acontecer, ele reabre sozinho.
            </p>
            <ErrorList errors={resolved} />
          </details>
        </section>
      ) : null}
    </AdminPage>
  );
}
