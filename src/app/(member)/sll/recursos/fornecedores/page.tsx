import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SLL_SUPPLIERS_PATH } from '@/features/sellbridge/catalog-links';
import { SupplierCatalog } from '@/features/sellbridge/server/supplier-catalog';
import { getSllPublishedResources } from '@/features/sll/server/catalog';
import { requireSllResourceAccess } from '@/features/sll/server/resource-access';
import type { SearchParams } from '@/lib/search-params';

export const metadata: Metadata = { title: 'Fornecedores · SLL' };

export default async function SllSupplierPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { products, session } = await requireSllResourceAccess(SLL_SUPPLIERS_PATH);
  const [resources, params] = await Promise.all([getSllPublishedResources(), searchParams]);
  const partnerHref = resources.find((resource) => resource.slug === 'sellbridge')?.destination;

  if (!partnerHref) {
    notFound();
  }

  return (
    <SupplierCatalog
      hasChoice={products.length > 1}
      userId={session.user.id}
      path={SLL_SUPPLIERS_PATH}
      params={params}
      partnerHref={partnerHref}
    />
  );
}
