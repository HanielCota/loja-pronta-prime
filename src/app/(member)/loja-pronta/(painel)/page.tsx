import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRightIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { brandLogoSrc } from '@/features/brand/steps';
import { getBrand } from '@/features/brand/server/brand';
import { StorePanel } from '@/features/loja-pronta/components/store-panel';
import { getStoreOverview } from '@/features/loja-pronta/server/overview';
import { PRODUCTS } from '@/features/products/catalog';
import { requireProduct } from '@/features/products/server/access';
import { LojaProntaStoreTools } from '@/features/sellbridge/components/catalog-link';
import { SellBridgeAccessLink } from '@/features/sellbridge/server/access-link';
import { SELLBRIDGE_BUSY_PARAM } from '@/features/sellbridge/catalog-links';
import { getParam, type SearchParams } from '@/lib/search-params';
import { listLegacyStoresForUser } from '@/features/legacy-stores/server/queries';
import { LegacyStoreHistory } from '@/features/legacy-stores/components/store-history';
import { AreaPage, panelCard } from '@/features/member/components/area-shell';
import { CONVERSATION_PATH } from '@/features/loja-pronta/steps';
import { getAssistedDeliveryStatus } from '@/features/loja-pronta/server/assisted-delivery';
import { canUseShopee } from '@/features/shopee/authorization';
import { getShopeeConfiguration } from '@/features/shopee/server/client';
import { StoreSummary } from '@/features/legacy-stores/components/store-summary';

export const metadata: Metadata = {
  title: PRODUCTS['loja-pronta'].title,
};

/** Área do produto: só pra quem tem o produto (os outros voltam pro início). */
export default async function Page({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { session, products } = await requireProduct('loja-pronta');
  // Com o caminho automático ligado, `loja-pronta/layout.tsx` já levou a compradora a /minha-loja.
  const sellBridgeBusy = getParam((await searchParams)[SELLBRIDGE_BUSY_PARAM]) === 'aguarde';
  const [{ phase, conversation }, brand, previousStores] = await Promise.all([
    getStoreOverview(session.user.id),
    getBrand(session.user.id),
    listLegacyStoresForUser(session.user.id),
  ]);
  if (previousStores.length && phase === 1 && conversation === 'nao-comecou') {
    return (
      <AreaPage
        hasChoice={products.length > 1}
        area="loja-pronta"
        crumb="Loja Pronta"
        title="Suas lojas"
        intro="Sua loja anterior está salva. Continue com ela sem começar de novo."
      >
        <LegacyStoreHistory
          stores={previousStores}
          basePath="/loja-pronta/previous-stores"
          canContinue
        />
        <details className={`group/store ${panelCard} gap-5`}>
          <StoreSummary>Quero montar outra loja</StoreSummary>
          <p className="mt-4 text-body text-muted-foreground">
            Use esta opção só para criar uma loja nova. Sua loja anterior continua salva.
          </p>
          <Button asChild className="mt-4 w-fit" variant="soft">
            <Link href={CONVERSATION_PATH}>
              Começar uma nova loja
              <ArrowRightIcon aria-hidden="true" />
            </Link>
          </Button>
        </details>
        <LojaProntaStoreTools>
          <SellBridgeAccessLink busy={sellBridgeBusy} />
        </LojaProntaStoreTools>
      </AreaPage>
    );
  }
  const deliveryStatus = await getAssistedDeliveryStatus(session.user.id, phase);
  return (
    <StorePanel
      user={session.user}
      hasChoice={products.length > 1}
      phase={phase}
      deliveryStatus={deliveryStatus}
      connectionOpen={canUseShopee(getShopeeConfiguration(), session.user.id, session.user.role)}
      conversation={conversation}
      sellBridgeLink={<SellBridgeAccessLink busy={sellBridgeBusy} />}
      previousStores={
        <LegacyStoreHistory
          stores={previousStores}
          basePath="/loja-pronta/previous-stores"
          canContinue
        />
      }
      brand={{
        name: brand.name,
        logoStatus: brand.logoStatus,
        logoSrc: brand.logoImage ? brandLogoSrc(brand) : null,
        confirmed: Boolean(brand.completedAt),
      }}
    />
  );
}
