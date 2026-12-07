import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Archive,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Download,
  Percent,
  SearchX,
  Upload,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { requireAdmin } from '@/features/admin/server/access';
import { LeadDirectory } from '@/features/leads/components/lead-directory';
import { LeadFilters } from '@/features/leads/components/lead-filters';
import {
  LEAD_STAGES,
  leadFilterParams,
  parseLeadFilters,
  stageLabels,
  todayInBrazil,
} from '@/features/leads/model';
import { getLeadListing, leadOptions } from '@/features/leads/server/queries';
import { adminCard } from '@/features/admin/components/admin-card';
import { type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Contatos', robots: { index: false, follow: false } };

const card = cn(adminCard, '@container gap-4');
const metricTile =
  'flex h-full min-w-0 flex-col gap-2 rounded-2xl bg-muted p-3 wrap-anywhere sm:p-4 forced-colors:border forced-colors:border-[CanvasText]';
const linkFocus =
  'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const numberFormat = new Intl.NumberFormat('pt-BR');

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAdmin('/leads');
  const filters = parseLeadFilters(await searchParams);
  // Só os filtros conhecidos e já normalizados seguem pros links de página e de exportação.
  const params = leadFilterParams(filters);
  // Uma data só pra lista, os números e os destaques de retorno, lidos da mesma foto do banco.
  const today = todayInBrazil();
  const [{ list, overview }, options] = await Promise.all([
    getLeadListing(filters, today),
    leadOptions(),
  ]);

  const href = (updates: Record<string, string>) => {
    const next = new URLSearchParams(params);
    next.delete('pagina');

    for (const [key, value] of Object.entries(updates)) {
      if (value) {
        next.set(key, value);
      } else {
        next.delete(key);
      }
    }

    return next.size ? `/leads?${next}#lead-list` : '/leads#lead-list';
  };
  const clearHref = filters.archived ? '/leads?arquivados=sim#lead-list' : '/leads#lead-list';
  const metrics = [
    {
      label: 'Contatos ativos',
      value: numberFormat.format(overview.total),
      Icon: UsersRound,
      href: '/leads#lead-list',
    },
    {
      label: 'Retornos até hoje',
      value: numberFormat.format(overview.due),
      Icon: CalendarClock,
      href: '/leads?retornos=hoje#lead-list',
    },
    {
      label: 'Vendas concluídas',
      value: numberFormat.format(overview.won),
      Icon: CircleCheck,
      href: '/leads?etapa=won#lead-list',
    },
    {
      label: 'Conversão',
      value: overview.conversion === null ? '—' : `${numberFormat.format(overview.conversion)}%`,
      hint: 'Entre contatos encerrados',
      Icon: Percent,
    },
  ];
  const listTitle = filters.archived
    ? 'Contatos arquivados'
    : filters.due
      ? 'Retornos até hoje'
      : 'Lista de contatos';
  const hasFilters = Boolean(
    filters.q || filters.stage || filters.product || filters.source || filters.owner || filters.due,
  );

  return (
    <AdminPage
      title="Contatos"
      intro="Consulte seus contatos, acompanhe as vendas e veja quem precisa de retorno."
      centerActions
      actions={
        <Button asChild className="sm:w-auto">
          <Link href="/leads/novo">
            <UserPlus aria-hidden="true" />
            Novo contato
          </Link>
        </Button>
      }
    >
      <section aria-label="Resumo dos contatos ativos" className={card}>
        <div className="grid auto-rows-fr grid-cols-2 gap-3 @min-[42rem]:grid-cols-4">
          {metrics.map(({ label, value, hint, Icon, href: target }) => {
            const contents = (
              <>
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span className="text-title-lg font-semibold tabular-nums">{value}</span>
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-soft text-link">
                    <Icon aria-hidden="true" className="size-5" />
                  </span>
                </div>
                <span className="flex items-center gap-1 text-sm font-semibold">
                  <span className="min-w-0">{label}</span>
                  {target ? (
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" />
                  ) : null}
                </span>
                {hint ? <span className="text-sm text-muted-foreground">{hint}</span> : null}
              </>
            );

            return target ? (
              <Link
                className={cn(metricTile, linkFocus, 'text-link hover:bg-primary-soft')}
                data-lead-metric
                href={target}
                key={label}
              >
                {contents}
              </Link>
            ) : (
              <div className={metricTile} data-lead-metric key={label}>
                {contents}
              </div>
            );
          })}
        </div>
        <details className="group border-t border-border">
          <summary
            className={cn(
              linkFocus,
              '-mx-2 flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-2 py-2 text-sm font-semibold text-link hover:bg-muted [&::-webkit-details-marker]:hidden',
            )}
          >
            Etapas de venda
            <ChevronDown aria-hidden="true" className="size-5 shrink-0 group-open:rotate-180" />
          </summary>
          <nav aria-label="Filtrar por etapa de venda" className="pt-2">
            <ul className="grid auto-rows-fr grid-cols-2 gap-2 @min-[32rem]:grid-cols-3 @min-[58rem]:grid-cols-6">
              {LEAD_STAGES.map((stage) => (
                <li key={stage}>
                  <Link
                    href={href({ etapa: stage, arquivados: '', retornos: '' })}
                    aria-current={filters.stage === stage && !filters.archived ? 'page' : undefined}
                    className={cn(
                      linkFocus,
                      'flex h-full min-h-11 min-w-0 items-center justify-between gap-2 rounded-2xl px-3 py-2 text-sm hover:bg-primary-soft',
                      filters.stage === stage && !filters.archived
                        ? 'bg-primary-soft font-semibold text-link'
                        : 'bg-muted',
                    )}
                  >
                    <span className="min-w-0 wrap-anywhere">{stageLabels[stage]}</span>
                    <span className="font-semibold tabular-nums">
                      {numberFormat.format(overview.counts[stage] ?? 0)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </details>
      </section>

      <section aria-labelledby="lead-list" className={card}>
        <div className="flex flex-col gap-2 @min-[49rem]:flex-row @min-[49rem]:items-center @min-[49rem]:justify-between">
          <div className="flex flex-col gap-1">
            <h2 id="lead-list" className="scroll-mt-24 text-headline font-semibold">
              {listTitle}
            </h2>
            <p className="text-sm text-muted-foreground tabular-nums">
              {numberFormat.format(list.total)} {list.total === 1 ? 'contato' : 'contatos'}
            </p>
          </div>
          <nav
            aria-label="Ações da lista"
            className="-ms-3 flex flex-wrap items-center gap-2 @min-[49rem]:ms-0"
          >
            <Button asChild size="inline" variant="ghost" className="px-3">
              <Link href="/leads/importar">
                <Upload aria-hidden="true" /> Importar CSV
              </Link>
            </Button>
            <Button asChild size="inline" variant="ghost" className="px-3">
              <a href={params.size ? `/leads/exportar?${params}` : '/leads/exportar'}>
                <Download aria-hidden="true" /> Exportar CSV
              </a>
            </Button>
            <Button asChild size="inline" variant="ghost" className="px-3">
              <Link href={href({ arquivados: filters.archived ? '' : 'sim', retornos: '' })}>
                <Archive aria-hidden="true" />
                {filters.archived ? 'Ver ativos' : 'Ver arquivados'}
              </Link>
            </Button>
          </nav>
        </div>

        <LeadFilters
          key={params.toString()}
          filters={filters}
          options={options}
          clearHref={clearHref}
        />

        {list.rows.length ? (
          <LeadDirectory rows={list.rows} today={today} />
        ) : (
          <div className="flex flex-col items-start gap-2 rounded-2xl bg-muted p-4 sm:p-6">
            <SearchX aria-hidden="true" className="size-6 text-muted-foreground" />
            <p className="text-body font-semibold">
              {hasFilters
                ? 'Nenhum contato encontrado'
                : filters.archived
                  ? 'Nenhum contato arquivado'
                  : 'Nenhum contato ativo'}
            </p>
            {hasFilters || !filters.archived ? (
              <p className="max-w-[52ch] text-body text-pretty text-muted-foreground">
                {hasFilters
                  ? 'Tente outro termo ou limpe os filtros.'
                  : 'Cadastre um contato ou importe uma planilha para começar.'}
              </p>
            ) : null}
          </div>
        )}

        {list.pages > 1 ? (
          <nav
            aria-label="Páginas de contatos"
            className="flex flex-col items-start gap-1 border-t border-border pt-3 @min-[28rem]:flex-row @min-[28rem]:items-center @min-[28rem]:justify-between"
          >
            <p className="text-sm text-muted-foreground tabular-nums">
              Página {numberFormat.format(list.page)} de {numberFormat.format(list.pages)}
            </p>
            <div className="flex flex-wrap gap-3">
              {list.page > 1 ? (
                <Button asChild size="inline" variant="link">
                  <Link href={href({ pagina: String(list.page - 1) })}>Anterior</Link>
                </Button>
              ) : null}
              {list.page < list.pages ? (
                <Button asChild size="inline" variant="link">
                  <Link href={href({ pagina: String(list.page + 1) })}>Próxima</Link>
                </Button>
              ) : null}
            </div>
          </nav>
        ) : null}
      </section>
    </AdminPage>
  );
}
