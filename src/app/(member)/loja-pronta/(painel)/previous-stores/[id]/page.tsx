import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AreaPage, panelCard } from '@/features/member/components/area-shell';
import { requireProduct } from '@/features/products/server/access';
import { LegacyStoreDetail } from '@/features/legacy-stores/components/store-detail';
import { getLegacyStoreForUser } from '@/features/legacy-stores/server/queries';
import { recoveredStore } from '@/features/legacy-stores/server/catalog-data';
import { db } from '@/server/db';
import type { SearchParams } from '@/lib/search-params';

export const metadata: Metadata = { title: 'Loja anterior' };

export default async function PreviousStorePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const { page } = await searchParams;
  const basePath = `/loja-pronta/previous-stores/${encodeURIComponent(id)}`;
  const { session, products } = await requireProduct('loja-pronta', basePath);
  const data = await getLegacyStoreForUser(session.user.id, id, page);
  if (!data) {
    notFound();
  }

  const recovery = await recoveredStore(db.$client, session.user.id, data.productStoreId);
  return (
    <AreaPage
      hasChoice={products.length > 1}
      area="loja-pronta"
      crumb="Loja anterior"
      title={data.record.nome || data.record.shopee_nome || 'Loja anterior'}
    >
      <Button asChild variant="soft" size="inline" className="w-fit px-5">
        <Link href="/loja-pronta">
          <ArrowLeft aria-hidden="true" />
          Voltar às minhas lojas
        </Link>
      </Button>
      <section aria-labelledby="continue-store" className={`${panelCard} gap-4`}>
        <h2 id="continue-store" className="text-title font-semibold">
          Continue com esta loja
        </h2>
        <p className="text-body text-muted-foreground">
          O nome, a descrição e os produtos salvos continuam aqui. Confira o próximo passo sem
          refazer o cadastro ou a marca.
        </p>
        <Button asChild className="w-fit">
          <Link href={`${basePath}/continue`}>Retomar esta loja</Link>
        </Button>
      </section>
      {recovery ? (
        <Button asChild variant="soft" size="inline" className="w-fit px-5">
          <Link href={`/loja-pronta/previous-stores/${recovery.id}/import`}>
            Importar produtos recuperados
          </Link>
        </Button>
      ) : null}
      <LegacyStoreDetail
        store={data.record}
        linked={data.linked}
        products={data.products}
        total={data.total}
        purchases={data.purchases}
        page={data.page}
        pages={data.pages}
        basePath={basePath}
      />
    </AreaPage>
  );
}
