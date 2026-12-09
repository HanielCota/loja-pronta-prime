import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { panelCard } from '@/features/member/components/area-shell';
import { supplierSelectionLimits } from '../catalog-links';
import { SelectionSubmit } from '../components/selection-submit';
import type { SavedSupplierProduct } from '../supplier-choices';
import { canCreateSellBridgeEntryLink } from './entry-link';
import { canCreateStoreSetup } from './store-setup';
import {
  continueSupplierSelection,
  saveSupplierSelection,
  type SelectionContext,
} from './selection-actions';

export async function SupplierSelectionPanel({
  context,
  selection,
  groupedShopeePublicationEnabled,
}: {
  context: SelectionContext;
  selection: { supplierId: string; products: SavedSupplierProduct[] } | null | undefined;
  groupedShopeePublicationEnabled: boolean;
}) {
  const limit = supplierSelectionLimits[context.area];

  if (selection?.supplierId !== context.supplierId) {
    return (
      <form
        action={saveSupplierSelection.bind(null, context, 'choose')}
        className={panelCard}
        aria-labelledby="choose-supplier-title"
      >
        <h2 id="choose-supplier-title" className="text-headline font-semibold">
          Escolher fornecedor
        </h2>
        {selection?.products.length ? (
          <p className="text-body text-muted-foreground">
            Trocar de fornecedor limpa os produtos da sua seleção atual.
          </p>
        ) : null}
        <SelectionSubmit>
          {selection ? 'Trocar para este fornecedor' : 'Escolher este fornecedor'}
        </SelectionSubmit>
      </form>
    );
  }

  const count = selection.products.length;
  const hasVariations = selection.products.some((product) => product.hasVariations);
  const variationsPending = hasVariations && !groupedShopeePublicationEnabled;
  const [canContinue, canPrepare] = await Promise.all([
    count > 0 && !variationsPending && canCreateSellBridgeEntryLink(),
    context.area === 'loja-pronta' && count === 5 && !variationsPending && canCreateStoreSetup(),
  ]);

  return (
    <section className={panelCard} aria-labelledby="chosen-products-title">
      <h2 id="chosen-products-title" className="text-headline font-semibold">
        Sua seleção
      </h2>
      <p className="text-body text-muted-foreground">
        {count > 0
          ? `Produtos salvos: ${count} de ${limit}.`
          : `Escolha até ${limit} produtos deste fornecedor e salve a seleção.`}
      </p>
      {count > 0 ? (
        <form
          action={saveSupplierSelection.bind(null, context, 'remove')}
          aria-label="Remover produtos salvos"
        >
          <ul className="divide-y divide-border">
            {selection.products.map((product) => (
              <li
                key={product.id}
                className="flex flex-wrap items-center justify-between gap-x-4 py-1 text-body"
              >
                <span className="min-w-0 wrap-anywhere">
                  {product.title}
                  {product.hasVariations ? ' · Com variações' : ''}
                </span>
                <Button
                  type="submit"
                  name="product"
                  value={product.id}
                  variant="link"
                  size="inline"
                >
                  Remover <span className="sr-only">{product.title}</span>
                </Button>
              </li>
            ))}
          </ul>
        </form>
      ) : null}
      {canPrepare && (
        <Button asChild>
          <Link href="/loja-pronta/publicar">Preparar anúncios e marca</Link>
        </Button>
      )}
      {canContinue ? (
        <form
          action={continueSupplierSelection.bind(null, context)}
          className="flex flex-col gap-3"
          aria-label="Continuar com os produtos salvos"
        >
          <p className="text-body text-muted-foreground">
            Entre ou crie sua conta no SellBridge com os produtos salvos. Lá você pode conectar sua
            loja antes de publicar.
          </p>
          <SelectionSubmit continuing>Continuar no SellBridge</SelectionSubmit>
        </form>
      ) : count > 0 && !canPrepare ? (
        <p className="text-body text-muted-foreground">
          {variationsPending
            ? 'O envio de produtos com variações para a Shopee pelo SellBridge está em breve. Sua seleção continua salva.'
            : 'Continuar com a seleção no SellBridge estará disponível em breve.'}
        </p>
      ) : null}
    </section>
  );
}
