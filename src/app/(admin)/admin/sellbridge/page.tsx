import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { requireAdmin } from '@/features/admin/server/access';
import { FocusOnArrival } from '@/features/loja-pronta/components/focus-on-arrival';
import { panelCard } from '@/features/member/components/area-shell';
import {
  ADMIN_SELLBRIDGE_PATH,
  organizationViews,
  parseSellBridgeAdminQuery,
  readSellBridgeAdmin,
  readSellBridgeOrganizationName,
  sellBridgeAdminBackLink,
  sellBridgeAdminFilters,
  sellBridgeAdminHref,
  sellBridgeAdminTitle,
  type AdminQuery,
} from '@/features/sellbridge/server/admin-query';
import { SellBridgeAdminResults } from '@/features/sellbridge/server/admin-results';
import { SellBridgeError } from '@/features/sellbridge/server/client';
import type { SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';
import { consumeAttempt } from '@/server/auth/rate-limit';

export const metadata: Metadata = { title: 'SellBridge · Administração' };

const mainNavigation = {
  organizacoes: 'Organizações',
  fornecedores: 'Fornecedores',
  chave: 'Chave da API',
} as const;

const errorMessages = {
  not_configured:
    'A conexão com o SellBridge está em breve. A chave ainda precisa ser configurada.',
  invalid_token: 'O SellBridge recusou a chave. Confira se ela ainda está válida.',
  forbidden: 'A chave do SellBridge não tem permissão para esta consulta.',
  not_found: 'O SellBridge não encontrou este registro.',
  rate_limited: 'O limite de consultas foi atingido. Aguarde um pouco e tente novamente.',
  unavailable: 'O SellBridge está indisponível agora. Tente novamente em alguns instantes.',
  invalid_response: 'Não foi possível ler a resposta do SellBridge.',
  unexpected_status: 'Não foi possível concluir a consulta ao SellBridge.',
};

const periodErrors = {
  incomplete: 'Preencha as duas datas ou deixe as duas em branco.',
  invalid: 'Confira se as duas datas são válidas.',
  reversed: 'A data final deve ser igual ou posterior à data inicial.',
  too_long: 'Escolha um período de até 366 dias.',
};

export default async function SellBridgeAdminPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user } = await requireAdmin(ADMIN_SELLBRIDGE_PATH);
  const query = parseSellBridgeAdminQuery(await searchParams);
  const consultation = query && !query.periodError ? await consult(query, user.id) : null;
  const organizationId = query?.organizationId;
  const inOrganization = Boolean(
    organizationId &&
    query &&
    (Object.hasOwn(organizationViews, query.view) || query.view === 'historico'),
  );
  const view = query?.view ?? 'organizacoes';
  const back = query ? sellBridgeAdminBackLink(query) : undefined;
  const title =
    view === 'fornecedores' && query?.recordId
      ? 'Produtos do fornecedor'
      : sellBridgeAdminTitle(view);
  const organization =
    consultation && 'organization' in consultation ? consultation.organization : undefined;

  return (
    <AdminPage title={`${title} · SellBridge`} intro={organization} backLink={back}>
      <nav aria-label="Consultas do SellBridge" className="flex flex-wrap gap-2">
        {Object.entries(mainNavigation).map(([key, label]) => (
          <Button
            key={key}
            asChild
            className="w-auto px-4"
            variant={view === key && !query?.recordId ? 'default' : 'soft'}
          >
            <Link
              href={sellBridgeAdminHref({ view: key as keyof typeof mainNavigation, page: 1 })}
              prefetch={false}
              aria-current={view === key && !query?.recordId ? 'page' : undefined}
            >
              {label}
            </Link>
          </Button>
        ))}
      </nav>
      {inOrganization && organizationId ? (
        <nav aria-label="Consultas da organização" className="flex flex-wrap gap-2">
          {Object.entries(organizationViews).map(([key, label]) => {
            const current = view === key && !query?.recordId;

            return (
              <Button
                key={key}
                asChild
                className="w-auto px-4"
                variant={current ? 'default' : 'soft'}
              >
                <Link
                  href={sellBridgeAdminHref({
                    view: key as keyof typeof organizationViews,
                    organizationId,
                    page: 1,
                  })}
                  prefetch={false}
                  aria-current={current ? 'page' : undefined}
                >
                  {label}
                </Link>
              </Button>
            );
          })}
        </nav>
      ) : null}
      {query ? <AdminFilters query={query} /> : null}
      {query && consultation && 'result' in consultation ? (
        <SellBridgeAdminResults result={consultation.result} query={query} />
      ) : query?.periodError ? null : (
        <p className={cn(panelCard, 'text-body text-muted-foreground')}>
          {consultation && 'error' in consultation
            ? errorMessages[consultation.error]
            : 'Não foi possível abrir a consulta. Escolha uma opção do SellBridge.'}
        </p>
      )}
    </AdminPage>
  );
}

async function consult(query: AdminQuery, userId: string) {
  if (!(await consumeAttempt('sellBridgePerUser', userId))) {
    return { error: 'rate_limited' as const };
  }

  try {
    const result = await readSellBridgeAdmin(query);
    const organization =
      query.organizationId && query.view !== 'organizacao'
        ? await readSellBridgeOrganizationName(query.organizationId).catch(() => undefined)
        : undefined;
    return { result, organization };
  } catch (error) {
    if (error instanceof SellBridgeError) {
      return { error: error.code };
    }

    throw error;
  }
}

function AdminFilters({ query }: { query: AdminQuery }) {
  const { period, search } = sellBridgeAdminFilters(query);

  if (!period && !search) {
    return null;
  }

  const periodError = query.periodError && periodErrors[query.periodError];
  const invalidFrom = Boolean(periodError && (query.periodError !== 'incomplete' || !query.from));
  const invalidTo = Boolean(periodError && (query.periodError !== 'incomplete' || !query.to));
  const periodHint = 'sellbridge-period-hint';
  const periodErrorId = 'sellbridge-period-error';

  return (
    <search aria-label="Filtros da consulta">
      <form action={ADMIN_SELLBRIDGE_PATH} method="get" className={cn(panelCard, 'gap-4')}>
        <input type="hidden" name="consulta" value={query.view} />
        <input type="hidden" name="organizacao" value={query.organizationId} />
        {search ? (
          <FloatingLabelInput
            id="sellbridge-search"
            name="busca"
            type="search"
            label="Buscar"
            maxLength={100}
            defaultValue={query.search}
          />
        ) : null}
        {period ? (
          <fieldset className="grid gap-3 sm:grid-cols-2" aria-describedby={periodHint}>
            <legend className="mb-2 text-body font-semibold">Período</legend>
            <p id={periodHint} className="text-body text-muted-foreground sm:col-span-2">
              Informe as duas datas ou deixe em branco para ver os últimos 30 dias.
            </p>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="sellbridge-from">Data inicial</Label>
              <Input
                id="sellbridge-from"
                type="date"
                name="de"
                defaultValue={query.from}
                aria-invalid={invalidFrom || undefined}
                aria-describedby={invalidFrom ? `${periodHint} ${periodErrorId}` : periodHint}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="sellbridge-to">Data final</Label>
              <Input
                id="sellbridge-to"
                type="date"
                name="ate"
                defaultValue={query.to}
                aria-invalid={invalidTo || undefined}
                aria-describedby={invalidTo ? `${periodHint} ${periodErrorId}` : periodHint}
              />
            </div>
            {periodError ? (
              <FieldError id={periodErrorId} className="sm:col-span-2">
                {periodError}
              </FieldError>
            ) : null}
            {periodError ? (
              <FocusOnArrival targetId={invalidFrom ? 'sellbridge-from' : 'sellbridge-to'} />
            ) : null}
          </fieldset>
        ) : null}
        <Button type="submit" variant="soft" className="w-fit">
          Consultar
        </Button>
      </form>
    </search>
  );
}
