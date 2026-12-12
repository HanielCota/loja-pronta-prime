import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { logoMessage } from '@/features/brand/logo-status';
import { getBrand } from '@/features/brand/server/brand';
import { BRAND_PATH } from '@/features/brand/steps';
import {
  deliveryApprovalFingerprint,
  shopeeDeliveryShopUrl,
} from '@/features/loja-pronta/assisted-delivery';
import { ASSISTED_DELIVERY_PATH } from '@/features/loja-pronta/delivery-paths';
import {
  assistedDeliveryReview,
  deliveryConfiguration,
  deliveryReadiness,
  newAssistedDeliveryPilot,
  ownAssistedDelivery,
} from '@/features/loja-pronta/server/assisted-delivery';
import {
  cancelOwnAssistedDelivery,
  submitAssistedDelivery,
} from '@/features/loja-pronta/server/assisted-delivery-actions';
import { getStorePhase } from '@/features/loja-pronta/server/store';
import { MemberAccessSteps } from '@/features/loja-pronta/components/member-access-steps';
import { AreaPage, panelCard } from '@/features/member/components/area-shell';
import { requireProduct } from '@/features/products/server/access';
import { getParam, type SearchParams } from '@/lib/search-params';
import { formatCentsBRL } from '@/lib/format-money';
import { ConfirmAction } from '@/features/staff/components/confirm-action';

export const metadata: Metadata = { title: 'Entrega da minha loja' };

const CANCEL_FAILURES = {
  'cancel-started': 'A entrega já começou. Acompanhe a publicação nesta página.',
  'cancel-changed': 'A solicitação mudou desde que você abriu a página. Confira a situação atual.',
} as const;

export default async function AssistedDeliveryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { session, products } = await requireProduct('loja-pronta', ASSISTED_DELIVERY_PATH);
  const [delivery, phase] = await Promise.all([
    ownAssistedDelivery(session.user.id),
    getStorePhase(session.user.id),
  ]);
  if (!delivery && phase !== 4) redirect('/loja-pronta');
  const config = newAssistedDeliveryPilot();
  const enabled = phase === 4 && config?.userId === session.user.id;
  const requestedReview = delivery?.offerReviewId ? delivery : undefined;
  const reviewConfig = requestedReview ? deliveryConfiguration() : enabled ? config : null;
  const shopId = requestedReview?.shopId ?? config?.shopId;
  const readiness = delivery && !delivery.startedAt ? await deliveryReadiness(delivery) : null;
  const needsReview = enabled && (!delivery || readiness === 'brand' || readiness === 'offers');
  const review =
    requestedReview || needsReview
      ? await assistedDeliveryReview(session.user.id, requestedReview)
      : null;
  const logoStatus = review && !review.brand ? (await getBrand(session.user.id)).logoStatus : null;
  const exhausted = logoStatus === 'exhausted';
  const result = getParam((await searchParams).resultado);
  const cancelFailure =
    result === 'cancel-started' || result === 'cancel-changed' ? CANCEL_FAILURES[result] : null;

  return (
    <AreaPage
      area="loja-pronta"
      hasChoice={products.length > 1}
      crumb="Entrega"
      title="Entrega da minha loja"
      intro="Acompanhe a aplicação da sua marca e a publicação dos primeiros anúncios."
    >
      {!delivery && result === 'cancel-canceled' ? (
        <output className="rounded-2xl bg-primary-soft p-5 text-body">
          Sua solicitação de entrega foi cancelada. Sua marca continua salva.
        </output>
      ) : null}
      {cancelFailure ? (
        <Alert>
          <AlertDescription>{cancelFailure}</AlertDescription>
        </Alert>
      ) : null}
      {result === 'invalid' || result === 'unavailable' ? (
        <p role="alert" className="text-body text-destructive">
          {result === 'invalid'
            ? 'Confira o link da sua loja na Shopee e tente de novo.'
            : 'A entrega ainda não pôde ser solicitada. Atualize a página e confira os dados.'}
        </p>
      ) : null}
      {delivery ? (
        <section className={panelCard} aria-labelledby="delivery-status">
          <h2 id="delivery-status" className="text-title font-semibold">
            {delivery.completedAt
              ? 'Sua loja está pronta'
              : requestedReview
                ? 'Aguardando sua aprovação'
                : delivery.startedAt
                  ? 'Publicação em andamento'
                  : 'Entrega solicitada'}
          </h2>
          <p className="text-body text-muted-foreground">
            {delivery.completedAt
              ? 'Sua marca foi aplicada e os cinco primeiros anúncios foram confirmados na Shopee.'
              : requestedReview
                ? 'Os anúncios confirmados foram preservados. Confira os produtos que ainda precisam ser publicados.'
                : delivery.startedAt
                  ? `${delivery.itemIds.filter(Boolean).length} de 5 anúncios confirmados na Shopee. Por enquanto, é só acompanhar.`
                  : readiness === 'brand' || readiness === 'offers'
                    ? 'A marca ou os produtos mudaram. Confira os dados atuais antes de atualizar sua aprovação.'
                    : 'Sua aprovação está registrada. Por enquanto, aguarde a publicação começar.'}
          </p>
          {delivery.completedAt ? (
            <Button asChild variant="soft">
              <a href={shopeeDeliveryShopUrl(delivery.shopId)}>Ver minha loja na Shopee</a>
            </Button>
          ) : !delivery.startedAt ? (
            <ConfirmAction
              label="Cancelar solicitação"
              title="Cancelar a entrega da sua loja?"
              description="A publicação desta solicitação será cancelada. Sua marca continua salva e você poderá solicitar a entrega de novo."
              variant="soft"
              cancelLabel="Manter solicitação"
            >
              <form action={cancelOwnAssistedDelivery}>
                <input type="hidden" name="deliveryId" value={delivery.id} />
                <Button
                  type="submit"
                  variant="destructive"
                  size="inline"
                  className="px-4 whitespace-normal hover:bg-destructive-soft hover:underline"
                >
                  Confirmar cancelamento
                </Button>
              </form>
            </ConfirmAction>
          ) : null}
        </section>
      ) : null}
      {!delivery && !enabled ? (
        <p className={`${panelCard} text-body text-muted-foreground`}>
          Seu progresso está salvo. A entrega assistida ainda está em preparação. Por enquanto, você
          pode voltar ao painel para acompanhar sua loja.
        </p>
      ) : null}
      {logoStatus ? (
        <section className={panelCard}>
          <h2 className="text-title font-semibold">A entrega precisa da sua marca</h2>
          <p className="text-body text-muted-foreground">
            {logoStatus === 'ready'
              ? 'Confira os dados da sua marca para continuar.'
              : logoMessage[logoStatus]}
          </p>
          <Button asChild variant="soft">
            {exhausted ? (
              <Link href="/perfil#suporte">Falar com o suporte</Link>
            ) : (
              <Link href={BRAND_PATH}>Ver minha marca</Link>
            )}
          </Button>
        </section>
      ) : null}
      {review?.brand && review.offers.length !== review.count ? (
        <section className={panelCard}>
          <h2 className="text-title font-semibold">Produtos em preparação</h2>
          <p className="text-body text-muted-foreground">
            {requestedReview
              ? 'Os anúncios confirmados continuam na Shopee. Aguarde até que os produtos restantes tenham preço, estoque e fotos para aprová-los.'
              : 'Sua marca está salva. Aguarde até que os cinco produtos tenham preço, estoque e fotos para poder solicitar a entrega.'}
          </p>
        </section>
      ) : null}
      {reviewConfig && shopId && review?.brand && review.offers.length === review.count ? (
        <section className={panelCard} aria-labelledby="delivery-review">
          <h2 id="delivery-review" className="text-title font-semibold">
            {requestedReview
              ? 'Confira os produtos restantes'
              : 'Confira seus cinco primeiros produtos'}
          </h2>
          <p className="text-body text-muted-foreground">
            A publicação usa o nome, o logo e a descrição que você confirmou para{' '}
            {review.brand.name}.
          </p>
          <ul className="divide-y divide-border">
            {review.offers.map((offer) => (
              <li
                key={offer.sku}
                className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3 text-body"
              >
                <span className="wrap-anywhere">{offer.title}</span>
                <span className="text-muted-foreground">{formatCentsBRL(offer.priceCents)}</span>
              </li>
            ))}
          </ul>
          <form action={submitAssistedDelivery} className="flex flex-col gap-4">
            <input
              type="hidden"
              name="approval"
              value={deliveryApprovalFingerprint(
                review.brand.fingerprint,
                review.offers,
                requestedReview?.offerReviewId ?? undefined,
              )}
            />
            {requestedReview ? null : <MemberAccessSteps invalid={result === 'access'} />}
            <FloatingLabelInput
              id="delivery-shop-url"
              name="shopUrl"
              label="Link público da sua loja"
              type="url"
              maxLength={200}
              readOnly
              aria-describedby="delivery-shop-help"
              defaultValue={shopeeDeliveryShopUrl(shopId)}
            />
            <p id="delivery-shop-help" className="text-sm text-muted-foreground">
              Este é o link da loja escolhida para o teste.
            </p>
            <Button>
              {delivery ? 'Atualizar minha aprovação' : 'Aprovar e solicitar entrega'}
            </Button>
          </form>
        </section>
      ) : null}
    </AreaPage>
  );
}
