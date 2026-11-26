import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { AreaPage, panelCard } from '@/features/member/components/area-shell';
import { SllPage } from '@/features/sll/sll-area-shell';
import { formatCentsBRL } from '@/lib/format-money';
import { getParam, parsePageNumber, type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';
import {
  SELLBRIDGE_MAX_PAGE,
  SLL_SUPPLIERS_PATH,
  type SupplierCatalogPath,
} from '../catalog-links';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { SellBridgeError } from './client';
import { readMemberSupplierCatalog } from './suppliers';

const cardGrid = 'grid gap-4 @lg:grid-cols-2';
const stockNumber = new Intl.NumberFormat('pt-BR');

export async function SupplierCatalog({
  hasChoice,
  userId,
  path,
  params,
  partnerHref,
}: {
  hasChoice: boolean;
  userId: string;
  path: SupplierCatalogPath;
  params: SearchParams;
  partnerHref?: string;
}) {
  const supplierPage = Math.min(parsePageNumber(params.pagina), SELLBRIDGE_MAX_PAGE);
  const productPage = Math.min(parsePageNumber(params.produtos), SELLBRIDGE_MAX_PAGE);
  const supplierId = getParam(params.fornecedor);
  const href = (page: number, supplier?: string, products = 1) => {
    const search = new URLSearchParams();

    if (page > 1) {
      search.set('pagina', String(page));
    }

    if (supplier) {
      search.set('fornecedor', supplier);
    }

    if (products > 1) {
      search.set('produtos', String(products));
    }

    return search.size ? `${path}?${search}` : path;
  };
  const result = (await consumeAttempt('sellBridgePerUser', userId))
    ? await readMemberSupplierCatalog({ supplierPage, productPage, supplierId }).catch(
        (error: unknown) => {
          if (error instanceof SellBridgeError) {
            return { kind: 'error' as const, code: error.code };
          }

          throw error;
        },
      )
    : { kind: 'error' as const, code: 'rate_limited' as const };
  const showProducts = result.kind === 'products';
  const showDirectory = result.kind === 'directory';
  const inSll = path === SLL_SUPPLIERS_PATH;
  const title = showProducts ? result.supplier.name : 'Fornecedores';
  const backLink = supplierId
    ? { href: href(supplierPage), label: 'Voltar aos fornecedores' }
    : inSll
      ? { href: '/sll/recursos', label: 'Voltar aos recursos' }
      : { href: '/loja-pronta', label: 'Voltar para minha loja' };
  const intro = showProducts
    ? 'Confira o custo e o estoque informado pelo fornecedor.'
    : 'Explore os fornecedores do SellBridge e veja os produtos de cada um.';
  const pagination = showProducts || showDirectory ? result.pagination : null;
  const page = showProducts ? productPage : supplierPage;
  const pageHref = (next: number) =>
    showProducts ? href(supplierPage, result.supplier.id, next) : href(next);
  const content = (
    <div className="@container flex flex-col gap-4">
      {showDirectory && result.suppliers.length > 0 ? (
        // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics for grid lists.
        <ul role="list" className={cardGrid}>
          {result.suppliers.map((supplier) => {
            const location = [supplier.city, supplier.state].filter(Boolean).join(', ');

            return (
              <li key={supplier.id} className={cn(panelCard, 'min-w-0 gap-3')}>
                <h2 className="text-headline font-semibold wrap-anywhere">{supplier.name}</h2>
                {supplier.niche || location ? (
                  <p className="text-body wrap-anywhere text-muted-foreground">
                    {[supplier.niche, location].filter(Boolean).join(' · ')}
                  </p>
                ) : null}
                {supplier.description ? (
                  <p className="text-body text-pretty wrap-anywhere">{supplier.description}</p>
                ) : null}
                <Button asChild variant="soft" className="mt-auto">
                  <Link href={href(supplierPage, supplier.id)} prefetch={false}>
                    Ver produtos <span className="sr-only">de {supplier.name}</span>
                  </Link>
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {showProducts && result.products.length > 0 ? (
        // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics for grid lists.
        <ul role="list" className={cardGrid}>
          {result.products.map((product) => (
            <li key={product.id} className={cn(panelCard, 'min-w-0 gap-3')}>
              <h2 className="text-headline font-semibold wrap-anywhere">{product.title}</h2>
              {product.color || product.size || product.sku ? (
                <p className="text-body wrap-anywhere text-muted-foreground">
                  {[product.color, product.size, product.sku && `Código ${product.sku}`]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              ) : null}
              <dl className="mt-auto flex flex-col gap-2 text-body">
                <div className="flex flex-wrap justify-between gap-x-3">
                  <dt>Custo no fornecedor</dt>
                  <dd className="font-semibold">{formatCentsBRL(product.costCents)}</dd>
                </div>
                {product.suggestedPriceCents === null ? null : (
                  <div className="flex flex-wrap justify-between gap-x-3">
                    <dt>Preço sugerido</dt>
                    <dd>{formatCentsBRL(product.suggestedPriceCents)}</dd>
                  </div>
                )}
                <div className="flex flex-wrap justify-between gap-x-3">
                  <dt>Estoque</dt>
                  <dd>{product.stock > 0 ? stockNumber.format(product.stock) : 'Sem estoque'}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      ) : null}
      {showDirectory && !result.suppliers.length ? (
        <CatalogNotice>Nenhum fornecedor disponível nesta página.</CatalogNotice>
      ) : null}
      {showProducts && !result.products.length ? (
        <CatalogNotice>Nenhum produto disponível nesta página.</CatalogNotice>
      ) : null}
      {result.kind === 'missing' || (result.kind === 'error' && result.code === 'not_found') ? (
        <CatalogNotice>Fornecedor indisponível. Volte à lista para escolher outro.</CatalogNotice>
      ) : null}
      {result.kind === 'error' && result.code !== 'not_found' ? (
        <CatalogNotice>
          {result.code === 'not_configured' || result.code === 'forbidden'
            ? 'O catálogo do SellBridge está em breve por aqui.'
            : 'Não foi possível consultar o SellBridge agora. Tente novamente em alguns instantes.'}
        </CatalogNotice>
      ) : null}
      {pagination ? (
        <SellBridgePagination
          label={showProducts ? 'Paginação dos produtos' : 'Paginação dos fornecedores'}
          page={page}
          totalPages={pagination.totalPages}
          previousHref={
            page > 1 ? pageHref(Math.min(page - 1, Math.max(1, pagination.totalPages))) : null
          }
          nextHref={
            page < Math.min(SELLBRIDGE_MAX_PAGE, pagination.totalPages) ? pageHref(page + 1) : null
          }
        />
      ) : null}
      {!supplierId && partnerHref ? (
        <Button asChild variant="link" size="inline" className="self-start whitespace-normal">
          <a href={partnerHref} target="_blank" rel="noreferrer">
            Abrir site do SellBridge <span className="sr-only">(abre em outra aba)</span>
          </a>
        </Button>
      ) : null}
    </div>
  );

  if (inSll) {
    return (
      <SllPage hasChoice={hasChoice} title={title} intro={intro} backLink={backLink}>
        {content}
      </SllPage>
    );
  }

  return (
    <AreaPage
      area="loja-pronta"
      hasChoice={hasChoice}
      title={title}
      intro={intro}
      backLink={backLink}
    >
      {content}
    </AreaPage>
  );
}

function CatalogNotice({ children }: { children: string }) {
  return <p className={cn(panelCard, 'text-body text-muted-foreground')}>{children}</p>;
}

export function SellBridgePagination({
  label,
  page,
  totalPages,
  previousHref,
  nextHref,
}: {
  label: string;
  page: number;
  totalPages: number;
  previousHref: string | null;
  nextHref: string | null;
}) {
  if (!previousHref && !nextHref) {
    return null;
  }

  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="text-body text-muted-foreground">
        Página {page} de {Math.max(1, totalPages)}
      </span>
      {previousHref ? (
        <Button asChild variant="soft" className="w-auto px-4">
          <Link href={previousHref} prefetch={false} rel="prev">
            Anterior
          </Link>
        </Button>
      ) : null}
      {nextHref ? (
        <Button asChild variant="soft" className="w-auto px-4">
          <Link href={nextHref} prefetch={false} rel="next">
            Próxima
          </Link>
        </Button>
      ) : null}
    </nav>
  );
}
