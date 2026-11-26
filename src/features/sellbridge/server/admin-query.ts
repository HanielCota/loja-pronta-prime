import { z } from 'zod';
import { getParam, parsePageNumber, type SearchParams } from '@/lib/search-params';
import { SELLBRIDGE_MAX_PAGE } from '../catalog-links';
import {
  getSellBridgeMe,
  readSellBridge,
  sellBridgePageOptions,
  type SellBridgeOptions,
} from './client';
import { paginationSchema } from './suppliers';

export const ADMIN_SELLBRIDGE_PATH = '/admin/sellbridge';

export const sellBridgeOrganizationId = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[^/\\%\p{Cc}]+$/u)
  .refine((value) => value !== '.' && value !== '..' && value.isWellFormed());

export const organizationViews = {
  organizacao: 'Visão geral',
  lojas: 'Lojas',
  catalogo: 'Catálogo',
  anuncios: 'Anúncios',
  pedidos: 'Pedidos',
  financeiro: 'Financeiro',
  chamados: 'Chamados',
} as const;

const labels = {
  organizacoes: 'Organizações',
  fornecedores: 'Fornecedores',
  historico: 'Histórico do pedido',
  chave: 'Chave da API',
  ...organizationViews,
};

const organizationRoutes = {
  catalogo: '/catalog/products',
  anuncios: '/listings',
  pedidos: '/orders',
  chamados: '/tickets',
} as const;

export type AdminView = keyof typeof labels;

export type AdminQuery = {
  view: AdminView;
  organizationId?: string;
  recordId?: string | undefined;
  page: number;
  listPage?: number | undefined;
  from?: string;
  to?: string;
  periodError?: 'incomplete' | 'invalid' | 'reversed' | 'too_long';
  search?: string;
};

export function parseSellBridgeAdminQuery(params: SearchParams): AdminQuery | null {
  const viewKey = getParam(params.consulta) ?? 'organizacoes';

  if (!Object.hasOwn(labels, viewKey)) {
    return null;
  }

  const selected = viewKey as AdminView;
  const uuid = z.uuid().optional();
  const organizationId = sellBridgeOrganizationId
    .optional()
    .safeParse(getParam(params.organizacao));
  const recordId = uuid.safeParse(getParam(params.registro));

  if (
    !organizationId.success ||
    !recordId.success ||
    (Object.hasOwn(organizationViews, selected) && !organizationId.data)
  ) {
    return null;
  }

  if (selected === 'historico' && (!organizationId.data || !recordId.data)) {
    return null;
  }

  const query: AdminQuery = {
    view: selected,
    page: Math.min(parsePageNumber(params.pagina), SELLBRIDGE_MAX_PAGE),
  };

  if (organizationId.data) {
    query.organizationId = organizationId.data;
  }

  if (recordId.data) {
    query.recordId = recordId.data;
    query.listPage = Math.min(parsePageNumber(params.paginaLista), SELLBRIDGE_MAX_PAGE);
  }

  const from = getParam(params.de);
  const to = getParam(params.ate);
  const search = getParam(params.busca)?.trim();
  const filters = sellBridgeAdminFilters({
    view: selected === 'historico' ? 'pedidos' : selected,
    page: 1,
  });

  if (filters.period && (from || to)) {
    const date = z.iso.date();
    const first = date.safeParse(from);
    const last = date.safeParse(to);

    if (first.success) {
      query.from = first.data;
    }

    if (last.success) {
      query.to = last.data;
    }

    if (!from || !to) {
      query.periodError = 'incomplete';
    } else if (!first.success || !last.success) {
      query.periodError = 'invalid';
    } else {
      const difference = Date.parse(last.data) - Date.parse(first.data);

      if (difference < 0) {
        query.periodError = 'reversed';
      } else if (difference >= 366 * 86_400_000) {
        query.periodError = 'too_long';
      }
    }
  }

  if (filters.search && search) {
    query.search = search.slice(0, 100);
  }

  if (query.periodError && !sellBridgeAdminFilters(query).period) {
    delete query.periodError;
    delete query.from;
    delete query.to;
  }

  return query;
}

export function sellBridgeAdminFilters({ view, recordId }: AdminQuery) {
  return {
    period: view === 'financeiro' || (view === 'pedidos' && !recordId),
    search: !recordId && (view === 'catalogo' || view === 'anuncios' || view === 'pedidos'),
  };
}

export function sellBridgeAdminHref({
  view,
  organizationId,
  recordId,
  page,
  listPage,
  from,
  to,
  search,
}: AdminQuery) {
  const params = new URLSearchParams({ consulta: view });

  if (organizationId) {
    params.set('organizacao', organizationId);
  }

  if (recordId) {
    params.set('registro', recordId);
  }

  if (recordId && listPage && listPage > 1) {
    params.set('paginaLista', String(listPage));
  }

  if (page > 1) {
    params.set('pagina', String(page));
  }

  if (from && to) {
    params.set('de', from);
    params.set('ate', to);
  }

  if (search) {
    params.set('busca', search);
  }

  return `${ADMIN_SELLBRIDGE_PATH}?${params}`;
}

export const sellBridgeAdminTitle = (view: AdminView) => labels[view];

export function sellBridgeAdminBackLink(query: AdminQuery) {
  if (query.view === 'organizacao') {
    return {
      href: sellBridgeAdminHref({ view: 'organizacoes', page: query.page }),
      label: 'Voltar às organizações',
    };
  }

  if (!query.recordId) {
    return undefined;
  }

  if (query.view === 'historico') {
    return {
      href: sellBridgeAdminHref({ ...query, view: 'pedidos', page: 1 }),
      label: 'Voltar ao pedido',
    };
  }

  return {
    href: sellBridgeAdminHref({ ...query, recordId: undefined, page: query.listPage ?? 1 }),
    label: 'Voltar à lista',
  };
}

export function sellBridgeAdminRequest(query: AdminQuery) {
  if (query.periodError) {
    throw new Error('Invalid SellBridge report period.');
  }

  const { view, page, from, to, search } = query;
  const organizationId = query.organizationId
    ? encodeURIComponent(sellBridgeOrganizationId.parse(query.organizationId))
    : undefined;
  const recordId = query.recordId ? z.uuid().parse(query.recordId) : undefined;
  const pagination = new URLSearchParams({ page: String(page), pageSize: '20' });

  if (view === 'organizacoes') {
    return { path: '/organizations' as const, shape: 'page' as const, query: pagination };
  }

  if (view === 'fornecedores') {
    const path: `/${string}` = recordId ? `/suppliers/${recordId}/products` : '/suppliers';
    return { path, shape: 'page' as const, query: pagination };
  }

  if (!organizationId || view === 'chave') {
    throw new Error('A SellBridge organization is required.');
  }

  const base = `/organizations/${organizationId}` as const;

  if (view === 'organizacao') {
    return { path: base, shape: 'record' as const };
  }

  if (view === 'lojas') {
    return { path: `${base}/stores` as const, shape: 'list' as const };
  }

  if (view === 'historico') {
    if (!recordId) {
      throw new Error('A SellBridge order is required.');
    }

    return { path: `${base}/orders/${recordId}/history` as const, shape: 'record' as const };
  }

  if (view === 'financeiro') {
    const period = from && to ? new URLSearchParams({ from, to }) : undefined;
    return { path: `${base}/financials/summary` as const, shape: 'record' as const, query: period };
  }

  const path = `${base}${organizationRoutes[view]}` as const;

  if (recordId) {
    return { path: `${path}/${recordId}` as const, shape: 'record' as const };
  }

  if (view === 'pedidos' && from && to) {
    pagination.set('from', from);
    pagination.set('to', to);
  }

  if (search && view !== 'chamados') {
    pagination.set('search', search);
  }

  return { path, shape: 'page' as const, query: pagination };
}

const recordSchema = z.record(z.string(), z.unknown());
const singleSchema = z.object({ data: recordSchema });
const listSchema = z.object({ data: z.array(recordSchema) });
const pageSchema = listSchema.extend({ pagination: paginationSchema });

export async function readSellBridgeOrganizationName(organizationId: string) {
  const { result } = await readSellBridge(
    `/organizations/${encodeURIComponent(sellBridgeOrganizationId.parse(organizationId))}`,
    z.object({ data: z.object({ name: z.string() }) }),
    undefined,
    sellBridgePageOptions,
  );
  return result.data.name;
}

export async function readSellBridgeAdmin(query: AdminQuery, options?: SellBridgeOptions) {
  const requestOptions = { ...sellBridgePageOptions, ...options };

  if (query.view === 'chave') {
    const { data } = await getSellBridgeMe(requestOptions);
    return { kind: 'key' as const, ...data };
  }

  const request = sellBridgeAdminRequest(query);

  if (request.shape === 'record') {
    const { result } = await readSellBridge(
      request.path,
      singleSchema,
      request.query,
      requestOptions,
    );
    return { kind: 'record' as const, record: result.data };
  }

  if (request.shape === 'list') {
    const { result } = await readSellBridge(request.path, listSchema, undefined, requestOptions);
    return { kind: 'list' as const, records: result.data, pagination: null };
  }

  const { result } = await readSellBridge(request.path, pageSchema, request.query, requestOptions);
  return { kind: 'list' as const, records: result.data, pagination: result.pagination };
}
