import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { AreaPage, panelCard } from '@/features/member/components/area-shell';
import { requireProduct } from '@/features/products/server/access';
import { LOJA_PRONTA_SUPPLIERS_PATH } from '@/features/sellbridge/catalog-links';
import { StoreSetupForm } from '@/features/sellbridge/components/store-setup-form';
import { findLojaProntaPurchase } from '@/features/sellbridge/server/loja-pronta-bridge';
import { editStoreSetup } from '@/features/sellbridge/server/store-setup-actions';
import {
  canCreateStoreSetup,
  loadStoreSetup,
  readSetupReceipt,
} from '@/features/sellbridge/server/store-setup';

export const metadata = { title: 'Preparar anúncios para a Shopee' };
const progress = {
  awaiting_approval: 'Aguardando sua aprovação',
  expired: 'Prazo de aprovação vencido',
  queued: 'Envio em andamento',
  completed: 'Envio concluído',
  partial: 'Envio concluído com pendências',
  failed: 'A Shopee não aceitou o envio',
};

export default async function PublishStorePage() {
  const { session, products } = await requireProduct('loja-pronta', '/loja-pronta/publicar');
  const eligible =
    !session.session.impersonatedBy && (await findLojaProntaPurchase(session.user.id));
  const [enabled, receipt] = eligible
    ? await Promise.all([canCreateStoreSetup(), readSetupReceipt(session.user.id)])
    : ([false, null] as const);
  const draft = enabled ? await loadStoreSetup(session.user.id).catch(() => null) : null;
  const showForm =
    draft &&
    (!receipt ||
      receipt.selectionVersion !== draft.selection.version ||
      receipt.status === 'expired' ||
      (!receipt.status && receipt.linkExpired));

  return (
    <AreaPage
      area="loja-pronta"
      hasChoice={products.length > 1}
      crumb="Publicar"
      title="Preparar anúncios para a Shopee"
      backLink={{ href: LOJA_PRONTA_SUPPLIERS_PATH, label: 'Voltar aos fornecedores' }}
    >
      {receipt && (
        <section className={panelCard}>
          <h2 className="text-title font-semibold">Último envio</h2>
          <p className="text-body">
            {receipt.status ? progress[receipt.status] : 'Confira o andamento na SellBridge.'}
          </p>
          <Button asChild variant="soft">
            <a href={receipt.destination}>
              {receipt.status === 'awaiting_approval'
                ? 'Revisar e aprovar na SellBridge'
                : 'Abrir na SellBridge'}
            </a>
          </Button>
        </section>
      )}
      {showForm ? (
        <>
          <p className="text-body text-muted-foreground">
            Revise os textos e os preços. Na SellBridge, você escolhe a loja e aprova a publicação
            dos cinco anúncios e da marca.
          </p>
          <StoreSetupForm
            action={editStoreSetup.bind(null, {
              selection: draft.selection.version,
              brand: draft.brand.updatedAt?.getTime(),
              nonce: randomUUID(),
            })}
            names={draft.products.map(({ title }) => title)}
            suggestions={Boolean(process.env.DEEPSEEK_API_KEY?.trim())}
            initial={{
              revision: 0,
              fields: draft.products.map((product) => ({
                title: product.title.slice(0, 60),
                description: (product.description ?? '').slice(0, 5000),
                price: product.suggestedPriceCents
                  ? (product.suggestedPriceCents / 100).toFixed(2).replace('.', ',')
                  : '',
              })),
            }}
          />
        </>
      ) : !receipt ? (
        <section className={panelCard}>
          <p className="text-body">
            {enabled
              ? 'Confirme a marca e selecione cinco produtos disponíveis do mesmo fornecedor.'
              : 'A publicação pela SellBridge está indisponível para sua conta no momento.'}
          </p>
          <Button asChild variant="soft">
            <Link href={LOJA_PRONTA_SUPPLIERS_PATH}>Conferir minha seleção</Link>
          </Button>
        </section>
      ) : null}
    </AreaPage>
  );
}
