import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { AreaPage, panelCard } from '@/features/member/components/area-shell';
import { SllPage } from '@/features/sll/sll-area-shell';
import { formatCentsBRL } from '@/lib/format-money';
import { getParam, parsePageNumber, type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';
import {
  SELLBRIDGE_MAX_PAGE,
  SLL_SUPPLIERS_PATH,
  supplierCatalogHref,
  supplierSelectionLimits,
  type SupplierCatalogPath,
} from '../catalog-links';
import { SelectionSubmit } from '../components/selection-submit';
import { resolveSavedSupplierChoices } from '../supplier-choices';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { SellBridgeError } from './client';
import { readSupplierSelection } from './selection';
import { saveSupplierSelection, type SelectionContext } from './selection-actions';
import { SupplierSelectionPanel } from './selection-panel';
import { readMemberSupplierCatalog } from './suppliers';

const cardGrid = 'grid gap-4 @lg:grid-cols-2';
const stockNumber = new Intl.NumberFormat('pt-BR');

const selectionMessages = new Map([
  ['saved', 'Sua seleção foi salva. Você pode voltar e continuar depois.'],
  ['changed', 'A seleção mudou em outra aba ou aparelho. Confira a lista e tente novamente.'],
  ['invalid', 'Algum produto ou fornecedor ficou indisponível. Revise a sua seleção.'],
  ['unavailable', 'Este fornecedor está sem produtos disponíveis no momento.'],
  ['busy', 'Não foi possível concluir agora. Tente novamente em alguns instantes.'],
  ['pending', 'A continuação no SellBridge está em breve. Sua seleção continua salva.'],
  [
    'variations',
    'Sua seleção continua salva. O envio de produtos com variações para a Shopee pelo SellBridge ainda está em breve.',
  ],
]);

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
  const inSll = path === SLL_SUPPLIERS_PATH;
  const area = inSll ? 'sll' : 'loja-pronta';
  const href = (page: number, supplier?: string, products = 1) =>
    supplierCatalogHref(path, page, supplier, products);
  const [selection, allowed] = await Promise.all([
    readSupplierSelection(userId, area),
    consumeAttempt('sellBridgePerUser', userId),
  ]);
  const result = allowed
    ? await readMemberSupplierCatalog({
        supplierPage,
        productPage,
        supplierId,
        includePhotos: true,
        grouped: !inSll,
        selectedIds:
          !inSll && selection && selection.supplierId === supplierId
            ? selection.products.map(({ id }) => id)
            : [],
        ...(inSll && selection
          ? { savedSupplier: { id: selection.supplierId, page: selection.supplierPage } }
          : {}),
      }).catch((error: unknown) => {
        if (error instanceof SellBridgeError) {
          const code = !inSll && error.code === 'not_found' ? 'not_configured' : error.code;
          return { kind: 'error' as const, code };
        }

        throw error;
      })
    : { kind: 'error' as const, code: 'rate_limited' as const };

  if (result.kind === 'empty') {
    redirect(supplierCatalogHref(path, supplierPage, undefined, 1, 'unavailable'));
  }

  const showProducts = result.kind === 'products';
  const showDirectory = result.kind === 'directory';
  const activeSelection =
    showProducts && selection?.supplierId === result.supplier.id ? selection : undefined;
  const groupedSelection =
    showProducts && activeSelection && !inSll
      ? {
          ...activeSelection,
          products: resolveSavedSupplierChoices(activeSelection.products, result.selected),
        }
      : undefined;
  const context: SelectionContext | undefined = showProducts
    ? {
        area,
        supplierId: result.supplier.id,
        supplierPage,
        productPage,
        version: selection?.version ?? 0,
      }
    : undefined;
  const status = getParam(params.selecao);
  const message =
    status === 'limit'
      ? `Você pode salvar até ${supplierSelectionLimits[area]} produtos. Desmarque um produto para escolher outro.`
      : selectionMessages.get(status ?? '');
  const title = showProducts ? result.supplier.name : 'Fornecedores';
  const backLink = supplierId
    ? { href: href(supplierPage), label: 'Voltar aos fornecedores' }
    : inSll
      ? { href: '/sll/recursos', label: 'Voltar aos recursos' }
      : { href: '/loja-pronta', label: 'Voltar para minha loja' };
  const intro = showProducts
    ? 'Confira o custo e o estoque informado pelo fornecedor.'
    : 'Compare os fornecedores do SellBridge e escolha de quem você quer vender.';
  const pagination = showProducts || showDirectory ? result.pagination : null;
  const page = showProducts ? productPage : supplierPage;
  const pageHref = (next: number) =>
    showProducts ? href(supplierPage, result.supplier.id, next) : href(next);
  const content = (
    <div className="@container flex flex-col gap-4">
      {message ? <output className={cn(panelCard, 'text-body')}>{message}</output> : null}
      {inSll && showDirectory && selection && result.savedProductPage !== null ? (
        <section className={panelCard} aria-labelledby="saved-supplier-title">
          <h2 id="saved-supplier-title" className="text-headline font-semibold">
            Sua seleção
          </h2>
          <p className="text-body text-muted-foreground">
            {selection.products.length > 0
              ? `Produtos salvos: ${selection.products.length}.`
              : 'Você escolheu um fornecedor. Agora pode selecionar os produtos.'}
          </p>
          <Button asChild variant="soft">
            <Link
              href={href(selection.supplierPage, selection.supplierId, result.savedProductPage)}
              prefetch={false}
            >
              Retomar minha seleção
            </Link>
          </Button>
        </section>
      ) : null}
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
                <SupplierDeadlines supplier={supplier} />
                <Button asChild variant="soft" className="mt-auto">
                  <Link
                    href={href(supplierPage, supplier.id, supplier.firstProductPage)}
                    prefetch={false}
                  >
                    Ver produtos <span className="sr-only">de {supplier.name}</span>
                  </Link>
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {showProducts && context && result.products.length > 0 ? (
        <>
          <SupplierDeadlines supplier={result.supplier} />
          <SupplierSelectionPanel
            context={{
              ...context,
              ...(groupedSelection
                ? {
                    removalAliases: result.selected.map(({ requestedId, product }) => [
                      requestedId,
                      product.id,
                    ]),
                  }
                : {}),
            }}
            selection={groupedSelection ?? selection}
            groupedShopeePublicationEnabled={result.groupedShopeePublicationEnabled}
          />
          <SupplierProducts
            products={result.products}
            selection={groupedSelection ?? activeSelection}
            context={context}
          />
        </>
      ) : null}
      {showDirectory && !result.suppliers.length ? (
        <CatalogNotice>Nenhum fornecedor disponível nesta página.</CatalogNotice>
      ) : null}
      {showProducts && !result.products.length ? (
        <section className={panelCard}>
          <p className="text-body text-muted-foreground">
            Os produtos desta página ficaram indisponíveis.
          </p>
          <Button asChild variant="soft">
            <Link
              href={href(supplierPage, result.supplier.id, result.firstProductPage)}
              prefetch={false}
            >
              Ver produtos disponíveis
            </Link>
          </Button>
        </section>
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

type CatalogProducts = Extract<
  Awaited<ReturnType<typeof readMemberSupplierCatalog>>,
  { kind: 'products' }
>['products'];

function SupplierProducts({
  products,
  selection,
  context,
}: {
  products: CatalogProducts;
  selection: Awaited<ReturnType<typeof readSupplierSelection>>;
  context: SelectionContext;
}) {
  const selected = new Set(selection?.products.map(({ id }) => id));
  const list = (
    // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics for grid lists.
    <ul role="list" className={cardGrid}>
      {products.map((product) => (
        <li key={product.id} className={cn(panelCard, 'min-w-0 gap-3')}>
          <div className="flex items-start gap-3">
            {product.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                alt={`Foto de ${product.title}`}
                className="size-24 shrink-0 rounded-2xl bg-muted object-contain"
                decoding="async"
                height={96}
                loading={product === products[0] ? 'eager' : 'lazy'}
                referrerPolicy="no-referrer"
                src={product.imageUrl}
                width={96}
              />
            ) : null}
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="text-headline font-semibold wrap-anywhere">{product.title}</h2>
              {product.color || product.size || product.sku ? (
                <p className="text-body wrap-anywhere text-muted-foreground">
                  {[product.color, product.size, product.sku && `Código ${product.sku}`]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              ) : null}
            </div>
          </div>
          {product.variations?.length ? (
            <details className="text-body">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold">
                Ver{' '}
                {product.variations.length === 1
                  ? '1 variação'
                  : `${product.variations.length} variações`}
              </summary>
              <ul className="list-disc space-y-1 pl-6 text-muted-foreground">
                {product.variations.map(({ id, color, size }) => (
                  <li className="wrap-anywhere" key={id}>
                    {[color, size].filter(Boolean).join(' · ')}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <dl className="mt-auto flex flex-col gap-2 text-body">
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt>Custo no fornecedor</dt>
              <dd className="font-semibold">
                {product.hasVariations ? 'A partir de ' : ''}
                {formatCentsBRL(product.costCents)}
              </dd>
            </div>
            {product.suggestedPriceCents === null ? null : (
              <div className="flex flex-wrap justify-between gap-x-3">
                <dt>Preço sugerido</dt>
                <dd>{formatCentsBRL(product.suggestedPriceCents)}</dd>
              </div>
            )}
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt>{product.hasVariations ? 'Estoque total' : 'Estoque'}</dt>
              <dd>{product.stock > 0 ? stockNumber.format(product.stock) : 'Sem estoque'}</dd>
            </div>
          </dl>
          {selection ? (
            <label className="flex min-h-12 items-center gap-3 text-body">
              <input
                type="checkbox"
                className="size-5 shrink-0"
                name="product"
                value={product.id}
                defaultChecked={selected.has(product.id)}
                aria-describedby={product.hasVariations ? 'supplier-variations-hint' : undefined}
              />
              Selecionar{' '}
              <span className="sr-only">
                {product.title} {product.sku}
              </span>
            </label>
          ) : null}
        </li>
      ))}
    </ul>
  );

  if (!selection) {
    return list;
  }

  return (
    <form
      key={`${context.supplierId}:${context.productPage}:${context.version}`}
      action={saveSupplierSelection.bind(
        null,
        { ...context, pageProductIds: products.map(({ id }) => id) },
        'products',
      )}
      className="flex flex-col gap-4"
      aria-labelledby="supplier-products-title"
    >
      <fieldset className="min-w-0">
        <legend id="supplier-products-title" className="mb-3 text-headline font-semibold">
          Produtos do fornecedor
        </legend>
        {context.area === 'loja-pronta' && products.some(({ hasVariations }) => hasVariations) ? (
          <p id="supplier-variations-hint" className="mb-3 text-body text-muted-foreground">
            Cada modelo conta como um produto. Ao selecionar um modelo, você inclui todas as
            variações dele.
          </p>
        ) : null}
        {list}
      </fieldset>
      <SelectionSubmit>Salvar produtos desta página</SelectionSubmit>
    </form>
  );
}

function SupplierDeadlines({
  supplier,
}: {
  supplier: { acceptWithinHours?: number; dispatchWithinHours?: number };
}) {
  return (
    // Rótulos curtos: com "Prazo para aceitar o pedido", a primeira linha quebrava no celular e
    // ficava diferente da segunda.
    <dl className="flex flex-col gap-2 text-body">
      <div className="flex flex-wrap justify-between gap-x-3">
        <dt className="text-muted-foreground">Aceite do pedido</dt>
        <dd className="font-semibold">{formatDeadline(supplier.acceptWithinHours)}</dd>
      </div>
      <div className="flex flex-wrap justify-between gap-x-3">
        <dt className="text-muted-foreground">Envio</dt>
        <dd className="font-semibold">{formatDeadline(supplier.dispatchWithinHours)}</dd>
      </div>
    </dl>
  );
}

function formatDeadline(hours: number | undefined) {
  if (hours === undefined || hours <= 0) {
    return 'Não informado';
  }

  return `Até ${stockNumber.format(hours)} ${hours === 1 ? 'hora' : 'horas'}`;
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
