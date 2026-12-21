import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ChevronRight, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { adminCard } from '@/features/admin/components/admin-card';
import { StoreInitial, StoreStatusPill } from '@/features/automatic-store/components/store-status';
import {
  parseStoreFilter,
  STORE_FILTERS,
  storeMatchesFilter,
  storesPage,
  type StoreFilter,
} from '@/features/automatic-store/store-approval';
import { STORE_SETUPS_PATH } from '@/features/automatic-store/store-approval-paths';
import { listStoreSetups } from '@/features/automatic-store/server/approval';
import { saveStoreAutopilotAction } from '@/features/automatic-store/server/approval-actions';
import { readStoreAutopilot } from '@/features/automatic-store/server/autopilot';
import { automaticStoreEnabled } from '@/features/automatic-store/server/flow';
import { requireStaff } from '@/features/staff/server/staff-guard';
import { hasAdminRole } from '@/lib/account-roles';
import { getParam, parsePageNumber, type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Lojas automáticas' };

const results: Record<string, string> = {
  'piloto-ligado': 'Piloto automático ligado. As lojas que esperavam aprovação vão ser publicadas.',
  'piloto-desligado': 'Piloto automático desligado. As próximas lojas esperam sua aprovação.',
  'sem-acesso': 'Nada mudou: sua sessão ou seu acesso mudou. Entre de novo e tente outra vez.',
};

const numberFormat = new Intl.NumberFormat('pt-BR');

/** Endereço da lista, guardando o filtro. A página 1 fica sem número, como o link do filtro. */
function listHref(filter: StoreFilter | null, page = 1) {
  const query = new URLSearchParams({
    ...(filter ? { filtro: filter } : {}),
    ...(page > 1 ? { pagina: String(page) } : {}),
  }).toString();
  return query ? `${STORE_SETUPS_PATH}?${query}` : STORE_SETUPS_PATH;
}

export default async function StoreSetupsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user } = await requireStaff(STORE_SETUPS_PATH, 'stores.deliver');
  const params = await searchParams;
  const filter = parseStoreFilter(getParam(params.filtro));
  const [stores, autopilot] = await Promise.all([listStoreSetups(), readStoreAutopilot()]);
  const requestedPage = parsePageNumber(params.pagina);
  const {
    page,
    pages,
    items: shown,
  } = storesPage(
    stores.filter((store) => storeMatchesFilter(store.status, filter)),
    requestedPage,
  );
  // Um link velho para uma página que não existe mais (a lista diminuiu) vai para a última.
  if (requestedPage > page) redirect(listHref(filter, page));
  const result = results[getParam(params.resultado) ?? ''];
  const counts = Object.fromEntries(
    Object.keys(STORE_FILTERS).map((key) => [
      key,
      stores.filter((store) => storeMatchesFilter(store.status, key as StoreFilter)).length,
    ]),
  ) as Record<StoreFilter, number>;
  const tabs: { key: StoreFilter | null; label: string; count: number }[] = [
    { key: null, label: 'Todas', count: stores.length },
    ...(Object.keys(STORE_FILTERS) as StoreFilter[]).map((key) => ({
      key,
      label: STORE_FILTERS[key].label,
      count: counts[key],
    })),
  ];
  const isAdmin = hasAdminRole(user.role);

  return (
    <AdminPage title="Lojas automáticas" intro="Confira cada loja antes de ela ir para a Shopee.">
      {result ? <output className="block text-body">{result}</output> : null}
      {!automaticStoreEnabled() ? (
        <p className={cn(adminCard, 'text-body text-muted-foreground')}>
          A montagem automática está em breve. A conexão com o SellBridge ainda precisa ser
          configurada.
        </p>
      ) : null}

      {/* Uma linha de ajuste, como nos Ajustes do iPhone: ícone, nome, estado e a ação no fim. */}
      <section
        aria-labelledby="autopilot-title"
        className={cn(adminCard, '@container flex-row flex-wrap items-center gap-4')}
      >
        <span
          aria-hidden="true"
          className={cn(
            'flex size-11 shrink-0 items-center justify-center rounded-full forced-colors:border forced-colors:border-[CanvasText]',
            autopilot ? 'bg-primary text-primary-foreground' : 'bg-primary-soft text-link',
          )}
        >
          <Zap className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
          <h2 id="autopilot-title" className="text-body font-semibold">
            Piloto automático · {autopilot ? 'ligado' : 'desligado'}
          </h2>
          <p className="text-sm text-pretty text-muted-foreground">
            {autopilot
              ? 'As lojas vão para a Shopee sozinhas, sem esperar aprovação.'
              : 'Cada loja espera alguém do suporte aprovar antes de publicar.'}
          </p>
        </div>
        {isAdmin ? (
          <form action={saveStoreAutopilotAction} className="w-full @min-[30rem]:w-auto">
            {autopilot ? null : <input type="hidden" name="autopilot" value="on" />}
            <Button variant="soft" className="w-full @min-[30rem]:w-auto">
              {autopilot ? 'Desligar' : 'Ligar'}
            </Button>
          </form>
        ) : (
          <p className="w-full text-sm text-muted-foreground @min-[30rem]:w-auto">
            Só um administrador muda isso.
          </p>
        )}
      </section>

      <section aria-labelledby="stores-title" className={cn(adminCard, '@container gap-5')}>
        <h2 id="stores-title" className="sr-only">
          Lojas
        </h2>
        {/* Filtros como controle segmentado: links de verdade, funcionam sem JavaScript. */}
        {/* Quando não cabe numa linha, quebra: nenhum filtro fica escondido fora da tela. */}
        <nav aria-label="Filtrar lojas">
          <ul className="flex w-fit max-w-full flex-wrap gap-1 rounded-3xl bg-segment p-1">
            {tabs.map((tab) => {
              const current = tab.key === filter;
              return (
                <li key={tab.label}>
                  <Link
                    href={listHref(tab.key)}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold whitespace-nowrap outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-colors motion-safe:duration-150',
                      current
                        ? 'bg-segment-thumb text-foreground shadow-sm forced-colors:border-2 forced-colors:border-[Highlight]'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {tab.label}
                    <span
                      className={cn(
                        'min-w-6 rounded-full px-1.5 text-center tabular-nums',
                        tab.key === 'aprovar' && tab.count > 0
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted',
                      )}
                    >
                      {numberFormat.format(tab.count)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {!shown.length ? (
          <p className="py-6 text-center text-body text-muted-foreground">
            {filter === 'aprovar'
              ? 'Nenhuma loja esperando aprovação. Tudo em dia.'
              : stores.length
                ? 'Nenhuma loja nesta situação.'
                : 'Nenhuma loja automática ainda.'}
          </p>
        ) : (
          // Safari drops the list semantics when the list markers are hidden.
          // oxlint-disable-next-line jsx-a11y/no-redundant-roles
          <ul role="list" className="-mx-2 flex flex-col">
            {shown.map((store) => {
              const title = store.storeName ?? store.name;
              return (
                <li key={store.userId} className="border-t border-border first:border-t-0">
                  <Link
                    href={`${STORE_SETUPS_PATH}/${encodeURIComponent(store.userId)}`}
                    className="group flex min-h-11 items-center gap-4 rounded-2xl px-2 py-3 outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-colors motion-safe:duration-150"
                  >
                    <StoreInitial name={title} className="hidden @min-[28rem]:flex" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1 @min-[40rem]:flex-row @min-[40rem]:items-center @min-[40rem]:gap-4">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-body font-semibold wrap-anywhere">{title}</span>
                        <span className="text-sm wrap-anywhere text-muted-foreground">
                          {store.name} · {store.email}
                        </span>
                      </span>
                      <StoreStatusPill status={store.status} />
                    </span>
                    <ChevronRight
                      aria-hidden="true"
                      className="size-5 shrink-0 text-muted-foreground group-hover:text-foreground"
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        {pages > 1 ? (
          <nav
            aria-label="Páginas"
            className="grid grid-cols-3 items-center gap-x-2 border-t border-border pt-4"
          >
            {page > 1 ? (
              <Button
                asChild
                className="col-start-1 row-start-1 justify-self-start wrap-anywhere whitespace-normal"
                size="inline"
                variant="link"
              >
                <Link href={listHref(filter, page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            <p className="col-start-2 row-start-1 text-center text-sm wrap-anywhere text-muted-foreground tabular-nums">
              Página {numberFormat.format(page)} de {numberFormat.format(pages)}
            </p>
            {page < pages ? (
              <Button
                asChild
                className="col-start-3 row-start-1 justify-self-end wrap-anywhere whitespace-normal"
                size="inline"
                variant="link"
              >
                <Link href={listHref(filter, page + 1)}>Próxima</Link>
              </Button>
            ) : null}
          </nav>
        ) : null}
      </section>
    </AdminPage>
  );
}
