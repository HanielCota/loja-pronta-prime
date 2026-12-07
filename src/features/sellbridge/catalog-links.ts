export const SLL_SUPPLIERS_PATH = '/sll/recursos/fornecedores';
export const LOJA_PRONTA_SUPPLIERS_PATH = '/loja-pronta/fornecedores';
export const SELLBRIDGE_MAX_PAGE = 10_000;
/** Painel com o aviso de esperar, quando ela tenta entrar na SellBridge muitas vezes seguidas. */
export const SELLBRIDGE_BUSY_PARAM = 'sellbridge';
export const SELLBRIDGE_BUSY_HREF = `/loja-pronta?${SELLBRIDGE_BUSY_PARAM}=aguarde`;
export const SELLBRIDGE_ENTRY_ORIGINS = [
  'https://app.sellbridge.com.br',
  'https://sellbridge.com.br',
] as const;

export type SupplierCatalogPath = typeof SLL_SUPPLIERS_PATH | typeof LOJA_PRONTA_SUPPLIERS_PATH;
export type SupplierCatalogArea = 'loja-pronta' | 'sll';

export const supplierCatalogPaths = {
  'loja-pronta': LOJA_PRONTA_SUPPLIERS_PATH,
  sll: SLL_SUPPLIERS_PATH,
} as const;

export const supplierSelectionLimits = { 'loja-pronta': 25, sll: 100 } as const;

export function supplierCatalogHref(
  path: SupplierCatalogPath,
  supplierPage: number,
  supplierId?: string,
  productPage = 1,
  status?: string,
) {
  const search = new URLSearchParams();

  if (supplierPage > 1) {
    search.set('pagina', String(supplierPage));
  }

  if (supplierId) {
    search.set('fornecedor', supplierId);
  }

  if (productPage > 1) {
    search.set('produtos', String(productPage));
  }

  if (status) {
    search.set('selecao', status);
  }

  return search.size ? `${path}?${search}` : path;
}
