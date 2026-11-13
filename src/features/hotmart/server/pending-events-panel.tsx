import Link from 'next/link';
import { ChevronDown, CircleCheck, RefreshCw, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { adminCard } from '@/features/admin/components/admin-card';
import { cn } from '@/lib/utils';
import { HotmartEventSearch } from '../components/event-search';
import { hotmartEventForReplay } from '../recovery';
import { retryHotmartPendingEvents } from './actions';
import { HOTMART_PENDING_PAGE_SIZE, type getHotmartPendingState } from './pending-events';

const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});
const numberFormat = new Intl.NumberFormat('pt-BR');

export function HotmartPendingEvents({
  state,
  query,
  page,
  historyQuery,
}: {
  state: Awaited<ReturnType<typeof getHotmartPendingState>>;
  query: string;
  page: number;
  historyQuery: string;
}) {
  const pages = Math.max(1, Math.ceil(state.total / HOTMART_PENDING_PAGE_SIZE));
  const pageHref = (number: number) => {
    const params = new URLSearchParams({ pagina: String(number) });

    if (query) {
      params.set('q', query);
    }

    if (historyQuery) {
      params.set('historico', historyQuery);
    }

    return `/admin/hotmart?${params}#hotmart-pending`;
  };
  const clearHref = historyQuery
    ? `/admin/hotmart?${new URLSearchParams({ historico: historyQuery })}#hotmart-pending`
    : '/admin/hotmart#hotmart-pending';

  return (
    <section className={cn(adminCard, '@container gap-5')} aria-labelledby="hotmart-pending">
      <div className="flex flex-col gap-1">
        <h2 id="hotmart-pending" className="scroll-mt-10 text-headline font-semibold">
          Pendências de acesso
        </h2>
        {state.all > 0 && !query ? (
          <p className="text-sm text-muted-foreground">
            Confira o motivo e siga a próxima ação indicada em cada aviso.
          </p>
        ) : null}
        {query ? (
          <p className="text-sm text-muted-foreground tabular-nums">
            {numberFormat.format(state.total)} {state.total === 1 ? 'resultado' : 'resultados'}
          </p>
        ) : null}
      </div>
      <HotmartEventSearch
        key={query}
        id="hotmart-search"
        name="q"
        label="Buscar pendências"
        hint="Por email, produto ou transação."
        query={query}
        anchor="hotmart-pending"
        clearHref={clearHref}
        preserve={{ historico: historyQuery }}
      />
      {state.all > 0 ? (
        <form
          action={retryHotmartPendingEvents}
          className="flex flex-col gap-3 rounded-2xl bg-muted p-3 @min-[42rem]:flex-row @min-[42rem]:items-center @min-[42rem]:justify-between"
        >
          <p className="max-w-[60ch] text-sm text-muted-foreground">
            Cada tentativa verifica até 50 avisos com dados completos.
          </p>
          <Button type="submit" variant="soft" className="@min-[42rem]:w-auto">
            <RefreshCw aria-hidden="true" />
            Tentar recuperar compras
          </Button>
        </form>
      ) : null}
      {state.events.length ? (
        <ol className="divide-y divide-border border-t border-border">
          {state.events.map(({ event, configured, recordedRevocation }) => {
            const canReplay = Boolean(hotmartEventForReplay(event));

            return (
              <li
                key={event.id}
                className="grid min-w-0 gap-x-6 gap-y-3 py-4 wrap-anywhere last:pb-0 @min-[46rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="text-body font-semibold">
                    {event.productName || 'Produto sem nome no aviso'}
                  </h3>
                  <p className="text-sm">{event.buyerEmail}</p>
                  <p className="text-sm text-muted-foreground">
                    ID Hotmart: {event.productId ?? 'Não informado'}
                  </p>
                  <time
                    dateTime={event.receivedAt.toISOString()}
                    className="text-sm text-muted-foreground tabular-nums"
                  >
                    {dateFormat.format(event.receivedAt)}
                  </time>
                </div>
                <div className="flex min-w-0 flex-col items-start gap-2">
                  <p className="rounded-2xl bg-destructive-soft px-3 py-1 text-sm font-medium text-destructive forced-colors:border forced-colors:border-[CanvasText]">
                    {event.result}
                  </p>
                  {!canReplay ? (
                    <p className="text-sm text-muted-foreground">
                      Faltam dados originais. Solicite o reenvio na Hotmart. A recuperação usa a
                      data original da compra.
                    </p>
                  ) : recordedRevocation ? (
                    <p className="text-sm text-muted-foreground">
                      Compra já registrada. Use “Tentar recuperar compras” para aplicar o reembolso
                      ou a contestação.
                    </p>
                  ) : configured ? (
                    <p className="text-sm text-muted-foreground">
                      Produto configurado. Use “Tentar recuperar compras”.
                    </p>
                  ) : null}
                  {!configured && !recordedRevocation ? (
                    <Button asChild variant="soft" size="inline" className="px-4">
                      <Link
                        href={`/admin/experts?codigo=${encodeURIComponent(event.productUcode)}#expert-offers`}
                      >
                        <Settings2 aria-hidden="true" />
                        Configurar produto
                      </Link>
                    </Button>
                  ) : null}
                </div>
                <details className="group @min-[46rem]:col-span-2">
                  <summary className="-mx-2 flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-2xl px-2 py-2 text-sm font-medium text-link outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                    Identificação da compra
                    <ChevronDown
                      aria-hidden="true"
                      className="size-5 shrink-0 group-open:rotate-180"
                    />
                  </summary>
                  <dl className="grid gap-3 rounded-2xl bg-muted p-3 text-sm text-muted-foreground @min-[39rem]:grid-cols-3">
                    <div>
                      <dt className="font-semibold text-foreground">Transação</dt>
                      <dd>{event.transaction}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-foreground">Código do produto</dt>
                      <dd>{event.productUcode}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-foreground">Aviso</dt>
                      <dd>
                        {event.id} · {event.event}
                      </dd>
                    </div>
                  </dl>
                </details>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="flex items-start gap-3 rounded-2xl bg-muted p-4 text-body text-muted-foreground">
          {!query ? (
            <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-progress-text" />
          ) : null}
          <p>
            {query
              ? 'Nenhuma pendência encontrada para essa busca.'
              : 'Nenhuma pendência de acesso.'}
          </p>
        </div>
      )}
      {pages > 1 ? (
        <nav
          aria-label="Páginas das pendências"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3"
        >
          <p className="text-sm text-muted-foreground tabular-nums">
            Página {numberFormat.format(page)} de {numberFormat.format(pages)}
          </p>
          <div className="flex flex-wrap gap-3">
            {page > 1 ? (
              <Button asChild variant="link" size="inline">
                <Link href={pageHref(page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            {page < pages ? (
              <Button asChild variant="link" size="inline">
                <Link href={pageHref(page + 1)}>Próxima</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </section>
  );
}
