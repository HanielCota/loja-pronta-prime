import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ArrowRight, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { TemplateProductPicker } from '@/features/loja-pronta/components/template-product-picker';
import { saveStoreTemplateProducts } from '@/features/loja-pronta/server/store-template-actions';
import {
  getStoreTemplate,
  readTemplateCatalog,
} from '@/features/loja-pronta/server/store-templates';
import {
  STORE_TEMPLATE_PRODUCTS,
  STORE_TEMPLATES_PATH,
} from '@/features/loja-pronta/store-templates';
import { SELLBRIDGE_MAX_PAGE } from '@/features/sellbridge/catalog-links';
import { SellBridgePagination } from '@/features/sellbridge/server/supplier-catalog';
import { requireStaff } from '@/features/staff/server/staff-guard';
import { getParam, parsePageNumber, type SearchParams } from '@/lib/search-params';
import { consumeAttempt } from '@/server/auth/rate-limit';

export const metadata: Metadata = { title: 'Produtos do modelo' };

const results = new Map([
  ['criado', 'Modelo criado. Agora escolha o fornecedor e os produtos.'],
  ['limite', `Escolha até ${STORE_TEMPLATE_PRODUCTS} produtos.`],
  ['invalido', 'Algum produto não está mais disponível na SellBridge. Confira e tente de novo.'],
  ['fornecedor', 'Este fornecedor não está mais disponível. Escolha outro.'],
  ['sellbridge', 'Não foi possível falar com a SellBridge agora. Tente de novo em instantes.'],
  ['aguarde', 'Muitas consultas seguidas à SellBridge. Espere um minuto e tente de novo.'],
]);

const errorMessages: Record<string, string> = {
  not_configured: 'A conexão com a SellBridge não está configurada neste ambiente.',
  forbidden: 'A chave da SellBridge não tem acesso ao catálogo.',
  invalid_token: 'A SellBridge recusou a chave. Confira a chave no servidor.',
  rate_limited: 'Muitas consultas seguidas à SellBridge. Espere um minuto e tente de novo.',
};

/** A última página que dá pra abrir (a SellBridge limita quantas páginas aceita). */
const lastPage = (total: number) => Math.min(SELLBRIDGE_MAX_PAGE, Math.max(1, total));

export default async function StoreTemplateProductsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const path = `${STORE_TEMPLATES_PATH}/${id}/produtos`;
  const { user } = await requireStaff(path, 'stores.deliver');
  if (!z.uuid().safeParse(id).success) notFound();
  const [template, query] = await Promise.all([getStoreTemplate(id), searchParams]);
  if (!template) notFound();

  const supplierPage = parsePageNumber(query.pagina);
  const productPage = parsePageNumber(query.produtos);
  const requested = z.uuid().safeParse(getParam(query.fornecedor));
  const supplierId = requested.success ? requested.data : undefined;
  const sameSupplier = Boolean(supplierId) && supplierId === template.supplierId;
  const savedIds = sameSupplier ? template.products.map((product) => product.id) : [];

  const href = (page: number, supplier?: string, products = 1) => {
    const search = new URLSearchParams();
    if (page > 1) search.set('pagina', String(page));
    if (supplier) search.set('fornecedor', supplier);
    if (products > 1) search.set('produtos', String(products));
    return search.size ? `${path}?${search}` : path;
  };

  // A consulta gasta a cota da chave da SellBridge, a mesma das alunas: o limite vale aqui também.
  const allowed = await consumeAttempt('sellBridgePerUser', user.id);
  const result = allowed
    ? await readTemplateCatalog({ supplierPage, productPage, supplierId, selectedIds: savedIds })
    : ({ kind: 'error', code: 'rate_limited' } as const);
  const notice = results.get(getParam(query.resultado) ?? '');
  const pageIds = new Set(result.kind === 'products' ? result.products.map((p) => p.id) : []);
  const kept = savedIds.filter((saved) => !pageIds.has(saved));

  return (
    <AdminPage
      title={result.kind === 'products' ? result.supplier.name : 'Escolha o fornecedor'}
      intro={
        result.kind === 'products'
          ? `Toque nos produtos para o modelo ${template.storeName}. Até ${STORE_TEMPLATE_PRODUCTS}.`
          : `Modelo ${template.storeName}. São os mesmos fornecedores da SellBridge que as alunas veem.`
      }
      backLink={
        supplierId
          ? { href: href(supplierPage), label: 'Trocar de fornecedor' }
          : { href: `${STORE_TEMPLATES_PATH}/${template.id}`, label: 'Voltar ao modelo' }
      }
    >
      {notice ? <output className={`${adminCard} text-body`}>{notice}</output> : null}

      {result.kind === 'error' ? (
        <p className={`${adminCard} text-body text-muted-foreground`}>
          {errorMessages[result.code] ??
            'Não foi possível falar com a SellBridge agora. Tente de novo em instantes.'}
        </p>
      ) : null}
      {result.kind === 'missing' || result.kind === 'empty' ? (
        <p className={`${adminCard} text-body text-muted-foreground`}>
          Este fornecedor não tem produtos disponíveis agora. Volte e escolha outro.
        </p>
      ) : null}

      {result.kind === 'directory' ? (
        <>
          {result.suppliers.length ? (
            <ul className="grid gap-4 sm:grid-cols-2">
              {result.suppliers.map((supplier) => {
                const current = supplier.id === template.supplierId;
                const place = [supplier.city, supplier.state].filter(Boolean).join(' - ');
                return (
                  <li key={supplier.id} className={`${adminCard} flex flex-col gap-2`}>
                    {current ? (
                      <p className="w-fit rounded-full bg-primary-soft px-3 py-0.5 text-sm font-semibold text-link">
                        Fornecedor atual do modelo
                      </p>
                    ) : null}
                    <h2 className="text-title font-semibold wrap-anywhere">{supplier.name}</h2>
                    {supplier.niche ? (
                      <p className="text-body wrap-anywhere">{supplier.niche}</p>
                    ) : null}
                    {place ? (
                      <p className="flex items-center gap-1.5 text-body text-muted-foreground">
                        <MapPin aria-hidden="true" className="size-4 shrink-0" />
                        {place}
                      </p>
                    ) : null}
                    <Button asChild variant={current ? 'default' : 'soft'} className="mt-2">
                      <Link
                        href={href(supplierPage, supplier.id, supplier.firstProductPage)}
                        prefetch={false}
                      >
                        Ver produtos
                        <ArrowRight aria-hidden="true" className="rtl:rotate-180" />
                      </Link>
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={`${adminCard} text-body text-muted-foreground`}>
              Nenhum fornecedor com produtos nesta página.
            </p>
          )}
          <SellBridgePagination
            label="Páginas dos fornecedores"
            page={supplierPage}
            totalPages={result.pagination.totalPages}
            previousHref={supplierPage > 1 ? href(supplierPage - 1) : null}
            nextHref={
              supplierPage < lastPage(result.pagination.totalPages) ? href(supplierPage + 1) : null
            }
          />
        </>
      ) : null}

      {result.kind === 'products' ? (
        <form action={saveStoreTemplateProducts} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={template.id} />
          <input type="hidden" name="supplierId" value={result.supplier.id} />
          <input type="hidden" name="supplierPage" value={supplierPage} />
          <input type="hidden" name="productPage" value={productPage} />
          {/* O que já foi escolhido em outras páginas continua escolhido. */}
          {kept.map((saved) => (
            <input key={saved} type="hidden" name="keep" value={saved} />
          ))}
          {template.supplierId && !sameSupplier && template.products.length ? (
            <p className={`${adminCard} text-body`}>
              O modelo tem {template.products.length}{' '}
              {template.products.length === 1 ? 'produto' : 'produtos'} de{' '}
              {template.supplierName ?? 'outro fornecedor'}. Ao salvar aqui, eles são trocados por
              estes.
            </p>
          ) : null}
          <TemplateProductPicker
            products={result.products}
            initialChecked={savedIds.filter((saved) => pageIds.has(saved))}
            keptElsewhere={kept.length}
            page={productPage}
            totalPages={result.pagination.totalPages}
            previousPage={productPage > 1 ? productPage - 1 : null}
            nextPage={productPage < lastPage(result.pagination.totalPages) ? productPage + 1 : null}
          />
        </form>
      ) : null}
    </AdminPage>
  );
}
