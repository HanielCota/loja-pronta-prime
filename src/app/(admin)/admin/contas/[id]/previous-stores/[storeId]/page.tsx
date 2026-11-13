import type { Metadata } from 'next';
import { eq } from 'drizzle-orm';
import { notFound } from 'next/navigation';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { requireAdmin } from '@/features/admin/server/access';
import { LegacyStoreDetail } from '@/features/legacy-stores/components/store-detail';
import { getLegacyStoreForUser } from '@/features/legacy-stores/server/queries';
import type { SearchParams } from '@/lib/search-params';
import { db } from '@/server/db';
import { user } from '@/server/db/schema';

export const metadata: Metadata = { title: 'Loja anterior · Administração' };

export default async function AdminPreviousStorePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; storeId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id, storeId } = await params;
  const accountPath = `/admin/contas/${encodeURIComponent(id)}`;
  const basePath = `${accountPath}/previous-stores/${encodeURIComponent(storeId)}`;
  await requireAdmin(basePath);
  const { page } = await searchParams;
  const [data, account] = await Promise.all([
    getLegacyStoreForUser(id, storeId, page),
    db.query.user.findFirst({ columns: { email: true }, where: eq(user.id, id) }),
  ]);
  if (!data || !account) {
    notFound();
  }

  return (
    <AdminPage
      backLink={{ href: `${accountPath}/etapa`, label: 'Voltar às lojas da aluna' }}
      title={data.record.nome || data.record.shopee_nome || 'Loja anterior'}
      intro={account.email}
    >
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
    </AdminPage>
  );
}
