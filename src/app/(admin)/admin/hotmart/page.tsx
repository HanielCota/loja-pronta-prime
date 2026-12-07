import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight, CircleAlert, CircleCheck, History, Plug } from 'lucide-react';
import { redirect } from 'next/navigation';
import { env } from '@/config/env';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { requireAdmin } from '@/features/admin/server/access';
import { HotmartEventSearch } from '@/features/hotmart/components/event-search';
import { HotmartSettingsForm } from '@/features/hotmart/components/settings-form';
import { isRetryableHotmartResult } from '@/features/hotmart/recovery';
import { getHotmartAdminState } from '@/features/hotmart/server/actions';
import {
  getHotmartPendingState,
  HOTMART_PENDING_PAGE_SIZE,
} from '@/features/hotmart/server/pending-events';
import { HotmartPendingEvents } from '@/features/hotmart/server/pending-events-panel';
import { adminCard } from '@/features/admin/components/admin-card';
import { getParam, parsePageNumber, type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Compras da Hotmart · Administração' };

const purchaseEventLabels: Record<string, string> = {
  PURCHASE_APPROVED: 'Compra aprovada',
  PURCHASE_COMPLETE: 'Compra concluída',
  PURCHASE_REFUNDED: 'Compra reembolsada',
  PURCHASE_CHARGEBACK: 'Pagamento contestado',
  PURCHASE_CANCELED: 'Compra cancelada',
};
const feedback: Record<string, string> = {
  'retry-failed':
    'Alguns avisos não puderam ser recuperados. A configuração salva foi mantida. Confira as pendências e tente de novo.',
  configured:
    'Produto configurado. Os avisos com dados completos foram verificados. Confira as pendências abaixo.',
  retried: 'Tentativa concluída. Confira abaixo os avisos que ainda precisam de correção.',
};
const card = cn(adminCard, '@container gap-5');
const numberFormat = new Intl.NumberFormat('pt-BR');
const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

export default async function HotmartAdminPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireAdmin('/admin/hotmart');
  const params = await searchParams;
  const requestedPage = parsePageNumber(params.pagina);
  // As buscas voltam normalizadas, e a página das pendências vem da mesma leitura da contagem.
  const [state, pending] = await Promise.all([
    getHotmartAdminState(params.historico),
    getHotmartPendingState(params.q, params.pagina),
  ]);
  const { query, page } = pending;
  const historyQuery = state.query;

  const pages = Math.max(1, Math.ceil(pending.total / HOTMART_PENDING_PAGE_SIZE));
  const pendingParams = new URLSearchParams();
  if (query) {
    pendingParams.set('q', query);
  }

  if (page > 1) {
    pendingParams.set('pagina', String(Math.min(page, pages)));
  }

  if (requestedPage > page) {
    if (historyQuery) {
      pendingParams.set('historico', historyQuery);
    }

    redirect(`/admin/hotmart?${pendingParams}#hotmart-pending`);
  }

  const result = getParam(params.resultado) ?? '';
  const message = Object.hasOwn(feedback, result) ? feedback[result] : undefined;
  const url = new URL('/api/hotmart/webhook', env.BETTER_AUTH_URL).toString();
  const sll =
    state.mappings.find((item) => item.access === 'sll' && item.primary)?.productUcode ?? '';
  const store =
    state.mappings.find((item) => item.access === 'loja-pronta' && item.primary)?.productUcode ??
    '';
  const setupComplete = Boolean(state.configured && sll && store);
  const sections = [
    {
      anchor: 'hotmart-pending',
      label: 'Pendências de acesso',
      value: numberFormat.format(pending.all),
      Icon: CircleAlert,
    },
    {
      anchor: 'hotmart-history',
      label: 'Histórico de avisos',
      value: `${numberFormat.format(state.events.length)} exibidos`,
      Icon: History,
    },
    {
      anchor: 'hotmart-config',
      label: 'Integração',
      value: setupComplete ? 'Configurada' : 'A configurar',
      Icon: Plug,
    },
  ];

  return (
    <AdminPage
      title="Compras da Hotmart"
      intro="Confira os avisos de compra, resolva pendências de acesso e configure os produtos."
    >
      {message ? (
        <output
          className={cn(
            card,
            'flex-row items-start gap-3 text-body',
            result === 'retry-failed' && 'text-destructive',
          )}
        >
          {result === 'retry-failed' ? (
            <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          ) : (
            <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-progress-text" />
          )}
          <span>{message}</span>
        </output>
      ) : null}
      <nav aria-label="Seções de compras da Hotmart" className={card}>
        <ul className="grid auto-rows-fr gap-3 @min-[38rem]:grid-cols-3">
          {sections.map(({ anchor, label, value, Icon }) => (
            <li key={anchor} className="min-w-0">
              <Link
                className="flex h-full min-h-11 items-center gap-3 rounded-2xl bg-muted p-3 text-link outline-none hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-4 forced-colors:border forced-colors:border-[CanvasText]"
                data-hotmart-summary
                href={`#${anchor}`}
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-soft">
                  <Icon aria-hidden="true" className="size-5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 wrap-anywhere">
                  <span className="text-headline font-semibold tabular-nums">{value}</span>
                  <span className="text-sm text-muted-foreground">{label}</span>
                </span>
                <ChevronRight aria-hidden="true" className="size-5 shrink-0 rtl:rotate-180" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <HotmartPendingEvents state={pending} query={query} page={page} historyQuery={historyQuery} />

      <section className={card} aria-labelledby="hotmart-history">
        <div className="flex flex-col gap-1">
          <h2 id="hotmart-history" className="scroll-mt-10 text-headline font-semibold">
            Histórico de avisos
          </h2>
          <p className="text-sm text-muted-foreground">
            Até 20 avisos, dos mais recentes aos mais antigos.
          </p>
        </div>
        <HotmartEventSearch
          key={historyQuery}
          id="hotmart-history-search"
          name="historico"
          label="Buscar no histórico"
          hint="Por produto, ID da Hotmart, código ou transação."
          query={historyQuery}
          anchor="hotmart-history"
          clearHref={
            pendingParams.size
              ? `/admin/hotmart?${pendingParams}#hotmart-history`
              : '/admin/hotmart#hotmart-history'
          }
          preserve={{ q: query, pagina: page > 1 ? String(page) : '' }}
        />
        {state.events.length ? (
          <ol className="divide-y divide-border border-t border-border">
            {state.events.map((event) => {
              const label = Object.hasOwn(purchaseEventLabels, event.event)
                ? purchaseEventLabels[event.event]
                : 'Outro aviso da Hotmart';

              return (
                <li
                  className="grid min-w-0 items-start gap-x-6 gap-y-3 py-4 wrap-anywhere last:pb-0 @min-[52rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_auto]"
                  key={event.id}
                >
                  <div className="flex min-w-0 flex-col items-start gap-2">
                    <h3 className="text-body font-semibold">
                      {event.productName || 'Produto sem nome no aviso'}
                    </h3>
                    <span className="rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground forced-colors:border forced-colors:border-[CanvasText]">
                      {label}
                    </span>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <p
                      className={cn(
                        'text-body font-medium',
                        isRetryableHotmartResult(event.result) && 'text-destructive',
                      )}
                    >
                      {event.result}
                    </p>
                    <p className="text-sm text-muted-foreground">Transação {event.transaction}</p>
                    <p className="text-sm text-muted-foreground">
                      Código do produto {event.productUcode}
                      {event.productId ? ` · ID ${event.productId}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1 text-sm text-muted-foreground @min-[52rem]:text-end">
                    <span className="font-medium">Recebido em</span>
                    <time dateTime={event.receivedAt.toISOString()} className="tabular-nums">
                      {dateFormat.format(event.receivedAt)}
                    </time>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="rounded-2xl bg-muted p-4 text-body text-muted-foreground">
            {historyQuery ? 'Nenhum aviso encontrado para essa busca.' : 'Nenhum aviso recebido.'}
          </p>
        )}
      </section>

      <section className={card} aria-labelledby="hotmart-config">
        <div className="flex flex-col gap-1">
          <h2 id="hotmart-config" className="scroll-mt-10 text-headline font-semibold">
            Configurar produtos
          </h2>
          <p className="text-sm text-muted-foreground">
            Cada código libera somente o acesso do produto correspondente.
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-2 rounded-2xl bg-muted p-4">
          <p className="text-body font-semibold">Endereço para cadastrar na Hotmart</p>
          <p className="text-sm font-medium wrap-anywhere text-link select-all">{url}</p>
          <p className="max-w-[65ch] text-sm text-muted-foreground">
            Depois de cadastrar o endereço, confira uma compra de teste no histórico. O email
            automático de primeiro acesso está em preparação.
          </p>
        </div>
        <HotmartSettingsForm
          configured={state.configured}
          secondaryConfigured={state.secondaryConfigured}
          sll={sll}
          store={store}
        />
      </section>
    </AdminPage>
  );
}
