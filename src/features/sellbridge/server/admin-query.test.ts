import { expect, test } from 'bun:test';
import {
  parseSellBridgeAdminQuery,
  sellBridgeAdminBackLink,
  sellBridgeAdminHref,
  sellBridgeAdminRequest,
} from './admin-query';

const organizationId = 'organization_example-1';
const recordId = 'b26d2f5f-4d6b-4e2d-8d8c-c525657ecd9d';

test('uses only the documented route and filters for each read request', () => {
  const base = `/organizations/${organizationId}`;
  const routes = {
    organizacoes: ['/organizations', '/organizations'],
    organizacao: [base, base],
    lojas: [`${base}/stores`, `${base}/stores`],
    catalogo: [`${base}/catalog/products`, `${base}/catalog/products/${recordId}`],
    anuncios: [`${base}/listings`, `${base}/listings/${recordId}`],
    pedidos: [`${base}/orders`, `${base}/orders/${recordId}`],
    chamados: [`${base}/tickets`, `${base}/tickets/${recordId}`],
    financeiro: [`${base}/financials/summary`, `${base}/financials/summary`],
    fornecedores: ['/suppliers', `/suppliers/${recordId}/products`],
  } as const;

  for (const [consulta, [listPath, detailPath]] of Object.entries(routes)) {
    const list = parseSellBridgeAdminQuery({ consulta, organizacao: organizationId });
    const detail = parseSellBridgeAdminQuery({
      consulta,
      organizacao: organizationId,
      registro: recordId,
    });
    expect(list && sellBridgeAdminRequest(list).path).toBe(listPath);
    expect(detail && sellBridgeAdminRequest(detail).path).toBe(detailPath);
  }

  const history = parseSellBridgeAdminQuery({
    consulta: 'historico',
    organizacao: organizationId,
    registro: recordId,
  });
  expect(history && sellBridgeAdminRequest(history).path).toBe(
    `${base}/orders/${recordId}/history`,
  );

  const orders = parseSellBridgeAdminQuery({
    consulta: 'pedidos',
    organizacao: organizationId,
    pagina: '20000',
    de: '2026-10-01',
    ate: '2026-11-01',
    busca: 'Café',
  });
  expect(orders && sellBridgeAdminRequest(orders).query?.toString()).toBe(
    'page=10000&pageSize=20&from=2026-10-01&to=2026-11-01&search=Caf%C3%A9',
  );
});

test('rejects unknown operations and forged IDs', () => {
  expect(parseSellBridgeAdminQuery({ consulta: 'entry-links' })).toBeNull();
  expect(
    parseSellBridgeAdminQuery({ consulta: 'pedidos', organizacao: '../../suppliers' }),
  ).toBeNull();
  expect(
    parseSellBridgeAdminQuery({
      consulta: 'catalogo',
      organizacao: organizationId,
      registro: 'x?foo=bar',
    }),
  ).toBeNull();
});

test('keeps the report and valid input visible when rejecting an invalid period', () => {
  const common = { consulta: 'financeiro', organizacao: organizationId };
  const incomplete = parseSellBridgeAdminQuery({ ...common, de: '2026-10-01' });
  expect(incomplete).toMatchObject({
    view: 'financeiro',
    organizationId,
    from: '2026-10-01',
    periodError: 'incomplete',
  });
  expect(() => incomplete && sellBridgeAdminRequest(incomplete)).toThrow(
    'Invalid SellBridge report period',
  );

  expect(
    parseSellBridgeAdminQuery({ ...common, de: 'invalid', ate: '2026-10-01' })?.periodError,
  ).toBe('invalid');
  expect(
    parseSellBridgeAdminQuery({ ...common, de: '2026-10-02', ate: '2026-10-01' })?.periodError,
  ).toBe('reversed');
  expect(
    parseSellBridgeAdminQuery({ ...common, de: '2025-01-01', ate: '2026-11-01' })?.periodError,
  ).toBe('too_long');
});

test('keeps the list page and filters when navigating to a record and its history', () => {
  const expected = `consulta=pedidos&organizacao=${organizationId}&pagina=3&de=2026-10-01&ate=2026-10-31&busca=ABC`;
  const detail = parseSellBridgeAdminQuery({
    consulta: 'pedidos',
    organizacao: organizationId,
    registro: recordId,
    paginaLista: '3',
    de: '2026-10-01',
    ate: '2026-10-31',
    busca: 'ABC',
  });

  if (!detail) {
    throw new Error('Expected an order detail query.');
  }

  expect(sellBridgeAdminRequest(detail).query).toBeUndefined();
  expect(sellBridgeAdminBackLink(detail)?.href).toBe(`/admin/sellbridge?${expected}`);
  expect(sellBridgeAdminBackLink({ ...detail, view: 'historico' })?.href).toBe(
    sellBridgeAdminHref(detail),
  );
  expect(sellBridgeAdminBackLink({ view: 'organizacao', organizationId, page: 2 })?.href).toBe(
    '/admin/sellbridge?consulta=organizacoes&pagina=2',
  );
});
