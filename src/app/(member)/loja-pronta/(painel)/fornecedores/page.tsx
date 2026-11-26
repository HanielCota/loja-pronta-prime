import type { Metadata } from 'next';
import { requireProduct } from '@/features/products/server/access';
import { LOJA_PRONTA_SUPPLIERS_PATH } from '@/features/sellbridge/catalog-links';
import { SupplierCatalog } from '@/features/sellbridge/server/supplier-catalog';
import type { SearchParams } from '@/lib/search-params';

export const metadata: Metadata = { title: 'Fornecedores · Loja Pronta' };

export default async function LojaProntaSupplierPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { products, session } = await requireProduct('loja-pronta', LOJA_PRONTA_SUPPLIERS_PATH);

  return (
    <SupplierCatalog
      hasChoice={products.length > 1}
      userId={session.user.id}
      path={LOJA_PRONTA_SUPPLIERS_PATH}
      params={await searchParams}
    />
  );
}
