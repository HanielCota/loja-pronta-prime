import Link from 'next/link';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { adminCard } from '@/features/admin/components/admin-card';
import { formatCentsBRL } from '@/lib/format-money';
import { cn } from '@/lib/utils';
import { SELLBRIDGE_MAX_PAGE } from '../catalog-links';
import { sellBridgeAdminPresentation } from './admin-fields';
import { sellBridgeAdminHref, type AdminQuery, type readSellBridgeAdmin } from './admin-query';
import { sellBridgeOrganizationId } from './client';
import { SellBridgePagination } from './supplier-catalog';

const calendarFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', dateStyle: 'short' });
const timeFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
});
const numberFormat = new Intl.NumberFormat('pt-BR');
const uuid = z.uuid();

const statusLabels = new Map([
  ['active', 'Ativo'],
  ['inactive', 'Inativo'],
  ['approved', 'Aprovado'],
  ['rejected', 'Rejeitado'],
  ['pending', 'Pendente'],
  ['paid', 'Pago'],
  ['shipped', 'Enviado'],
  ['delivered', 'Entregue'],
  ['cancelled', 'Cancelado'],
  ['canceled', 'Cancelado'],
  ['returned', 'Devolvido'],
  ['published', 'Publicado'],
  ['paused', 'Pausado'],
  ['publishing', 'Publicando'],
  ['error', 'Com erro'],
  ['connected', 'Conectado'],
  ['disconnected', 'Desconectado'],
  ['open', 'Aberto'],
  ['closed', 'Fechado'],
  ['low', 'Baixa'],
  ['normal', 'Normal'],
  ['medium', 'Média'],
  ['high', 'Alta'],
  ['urgent', 'Urgente'],
  // Assinatura (os mesmos estados do Stripe no SellBridge).
  ['free', 'Gratuita'],
  ['trialing', 'Em teste'],
  ['incomplete', 'Pagamento incompleto'],
  ['incomplete_expired', 'Pagamento expirado'],
  ['past_due', 'Pagamento atrasado'],
  ['unpaid', 'Não paga'],
]);

/**
 * O SellBridge manda alguns valores como códigos em inglês ("seller", "free"); a interface é toda
 * em português, então eles ganham um rótulo. Código desconhecido continua aparecendo como veio.
 */
const valueLabels: Readonly<Record<string, ReadonlyMap<string, string>>> = {
  kind: new Map([
    ['seller', 'Vendedora'],
    ['supplier', 'Fornecedor'],
    ['admin', 'Administração'],
  ]),
  'subscription.plan': new Map([
    ['free', 'Gratuito'],
    ['start', 'Start'],
    ['pro', 'Pro'],
    ['essential', 'Essencial'],
    ['essencial', 'Essencial'],
  ]),
};

const scopeLabels = new Map([
  ['organizations:read', 'Organizações'],
  ['stores:read', 'Lojas'],
  ['listings:read', 'Anúncios'],
  ['orders:read', 'Pedidos'],
  ['financials:read', 'Financeiro'],
  ['suppliers:read', 'Fornecedores'],
  ['catalog:read', 'Catálogo'],
  ['support:read', 'Chamados'],
  ['buyers:personal', 'Endereços de entrega'],
  ['links:create', 'Criar links de entrada'],
]);

type Result = Awaited<ReturnType<typeof readSellBridgeAdmin>>;

export function SellBridgeAdminResults({ result, query }: { result: Result; query: AdminQuery }) {
  if (result.kind === 'key') {
    return (
      <section className={cn(adminCard, 'gap-3')}>
        <h2 className="text-headline font-semibold">Permissões da chave</h2>
        <p className="text-body text-muted-foreground">
          Válida até {timeFormat.format(new Date(result.key.expiresAt))} ·{' '}
          {result.rateLimit.requestsPerMinute} consultas por minuto
        </p>
        <ul className="list-disc space-y-1 pl-5 text-body">
          {result.key.scopes.map((scope) => (
            <li key={scope}>{scopeLabels.get(scope) ?? scope}</li>
          ))}
        </ul>
      </section>
    );
  }

  const presentation = sellBridgeAdminPresentation(query);
  const getHeading = (record: Record<string, unknown>) => {
    const value = presentation.heading ? record[presentation.heading] : undefined;
    return typeof value === 'string' && value.trim() ? value : undefined;
  };

  if (result.kind === 'record') {
    const heading = getHeading(result.record);

    return (
      <div className="flex flex-col gap-4">
        {heading || Object.keys(presentation.fields).length ? (
          <section className={cn(adminCard, 'gap-4')}>
            {heading ? <h2 className="text-title font-semibold wrap-anywhere">{heading}</h2> : null}
            <RecordFields record={result.record} fields={presentation.fields} />
            {query.view === 'pedidos' && query.recordId ? (
              <Button asChild variant="soft" className="w-fit">
                <Link
                  href={sellBridgeAdminHref({ ...query, view: 'historico', page: 1 })}
                  prefetch={false}
                >
                  Ver histórico do pedido
                </Link>
              </Button>
            ) : null}
          </section>
        ) : null}
        {presentation.sections?.map((section) => {
          const rows = result.record[section.key];
          return (
            <section key={section.key} className={cn(adminCard, 'gap-3')}>
              <h2 className="text-headline font-semibold">{section.title}</h2>
              {Array.isArray(rows) && rows.length ? (
                // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics for flex lists.
                <ul role="list" className="flex flex-col divide-y divide-border">
                  {rows.map((row: unknown, index) =>
                    row && typeof row === 'object' ? (
                      <li className="py-3" key={index}>
                        <RecordFields
                          record={row as Record<string, unknown>}
                          fields={section.fields}
                        />
                      </li>
                    ) : null,
                  )}
                </ul>
              ) : (
                <p className="text-body text-muted-foreground">Nenhum registro.</p>
              )}
            </section>
          );
        })}
      </div>
    );
  }

  const { pagination } = result;
  const maxPage = Math.min(pagination?.totalPages ?? 0, SELLBRIDGE_MAX_PAGE);

  return (
    <>
      {result.records.length ? (
        // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics for flex lists.
        <ul role="list" className="flex flex-col gap-4">
          {result.records.map((record, index) => {
            const heading = getHeading(record) ?? 'Registro';
            const detail = recordLink(query, record.id);

            return (
              <li
                key={typeof record.id === 'string' ? record.id : index}
                className={cn(adminCard, 'gap-4')}
              >
                <h2 className="text-headline font-semibold wrap-anywhere">{heading}</h2>
                <RecordFields record={record} fields={presentation.fields} />
                {detail ? (
                  <Button asChild variant="soft" className="w-fit max-w-full px-4">
                    <Link href={detail.href} prefetch={false}>
                      {detail.label} <span className="sr-only">de {heading}</span>
                    </Link>
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={cn(adminCard, 'text-body text-muted-foreground')}>
          Nenhum registro encontrado.
        </p>
      )}
      {pagination ? (
        <SellBridgePagination
          label="Paginação da consulta"
          page={query.page}
          totalPages={maxPage}
          previousHref={
            query.page > 1
              ? sellBridgeAdminHref({
                  ...query,
                  page: Math.min(query.page - 1, Math.max(1, maxPage)),
                })
              : null
          }
          nextHref={
            query.page < maxPage ? sellBridgeAdminHref({ ...query, page: query.page + 1 }) : null
          }
        />
      ) : null}
    </>
  );
}

function recordLink(query: AdminQuery, id: unknown) {
  const schema = query.view === 'organizacoes' ? sellBridgeOrganizationId : uuid;
  const result = schema.safeParse(id);

  if (!result.success || query.recordId) {
    return null;
  }

  const recordId = result.data;

  if (query.view === 'organizacoes') {
    return {
      href: sellBridgeAdminHref({
        view: 'organizacao',
        organizationId: recordId,
        page: query.page,
      }),
      label: 'Ver organização',
    };
  }

  if (
    query.view === 'fornecedores' ||
    query.view === 'catalogo' ||
    query.view === 'anuncios' ||
    query.view === 'pedidos' ||
    query.view === 'chamados'
  ) {
    return {
      href: sellBridgeAdminHref({ ...query, recordId, page: 1, listPage: query.page }),
      label: query.view === 'fornecedores' ? 'Ver produtos' : 'Ver detalhes',
    };
  }

  return null;
}

function fieldValue(record: Record<string, unknown>, key: string) {
  const value = key.split('.').reduce<unknown>((current, part) => {
    if (current && typeof current === 'object' && Object.hasOwn(current, part)) {
      return (current as Record<string, unknown>)[part];
    }

    return undefined;
  }, record);

  if (typeof value === 'number') {
    return key.endsWith('Cents') ? formatCentsBRL(value) : numberFormat.format(value);
  }

  if (typeof value === 'boolean') {
    return value ? 'Sim' : 'Não';
  }

  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }

  const isDateField =
    key.endsWith('At') ||
    ['at', 'awaitingSince', 'subscription.periodEnd', 'period.from', 'period.to'].includes(key);

  if (
    isDateField &&
    /^\d{4}-\d{2}-\d{2}(?:T\d{2}:|$)/.test(value) &&
    Number.isFinite(Date.parse(value))
  ) {
    return (value.length === 10 ? calendarFormat : timeFormat).format(new Date(value));
  }

  const labels = Object.hasOwn(valueLabels, key) ? valueLabels[key] : undefined;
  if (labels) {
    return labels.get(value.toLowerCase()) ?? value;
  }

  return /status$|^priority$/i.test(key) ? (statusLabels.get(value) ?? value) : value;
}

function RecordFields({
  record,
  fields,
}: {
  record: Record<string, unknown>;
  fields: Readonly<Record<string, string>>;
}) {
  const entries = Object.entries(fields).flatMap(([key, label]) => {
    const value = fieldValue(record, key);
    return value === null ? [] : [{ key, label, value }];
  });

  if (!entries.length) {
    return null;
  }

  return (
    <dl className="@container grid gap-3 text-body">
      {entries.map(({ key, label, value }) => (
        <div
          key={key}
          className="grid min-w-0 gap-1 @sm:grid-cols-[minmax(9rem,1fr)_minmax(0,2fr)]"
        >
          <dt className="font-semibold">{label}</dt>
          <dd className="wrap-anywhere whitespace-pre-line text-muted-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
