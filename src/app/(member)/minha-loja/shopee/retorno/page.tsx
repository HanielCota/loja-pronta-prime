import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CardHeading } from '@/components/brand/card-heading';
import { Logo } from '@/components/brand/logo';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConnectionWaiter } from '@/features/automatic-store/components/connection-waiter';
import {
  AUTOMATIC_STORE_PATH,
  SHOPEE_RETURN_PATH,
  shopeeFailureMessage,
} from '@/features/automatic-store/journey';
import { readStoreProgress } from '@/features/automatic-store/server/progress';
import { CenteredMemberPage } from '@/features/member/components/area-shell';
import { requireProduct } from '@/features/products/server/access';
import { getParam, type SearchParams } from '@/lib/search-params';

export const metadata: Metadata = { title: 'Ligando sua loja' };

/** Volta da Shopee (o SellBridge redireciona para cá). Não mostra nenhuma tela do SellBridge. */
export default async function ShopeeReturnPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [{ session }, query] = await Promise.all([
    requireProduct('loja-pronta', SHOPEE_RETURN_PATH),
    searchParams,
  ]);
  const progress = await readStoreProgress(session.user.id);
  if (progress === null) redirect('/loja-pronta');
  if (progress.step !== 'shopee') redirect(AUTOMATIC_STORE_PATH);
  const failed = getParam(query.result) === 'failed';

  return (
    <CenteredMemberPage
      account={session.user}
      trail={[
        { href: '/', label: 'Início' },
        { href: AUTOMATIC_STORE_PATH, label: 'Minha loja' },
      ]}
      current="Ligando sua loja"
    >
      <div className="flex flex-col gap-6">
        <Logo expression={failed ? 'worried' : 'happy'} compact />
        {failed ? (
          <>
            <CardHeading
              className="mb-0"
              title="Sua loja não foi ligada"
              description="Nada foi publicado. Você pode tentar de novo agora."
            />
            <Alert variant="destructive">
              {shopeeFailureMessage(getParam(query.reason) ?? null)}
            </Alert>
            <Button asChild>
              <Link href={AUTOMATIC_STORE_PATH}>Tentar de novo</Link>
            </Button>
          </>
        ) : (
          <>
            <CardHeading
              className="mb-0"
              title="Quase lá"
              description="Estamos confirmando sua loja com a Shopee. Não feche esta página."
            />
            <ConnectionWaiter />
          </>
        )}
      </div>
    </CenteredMemberPage>
  );
}
