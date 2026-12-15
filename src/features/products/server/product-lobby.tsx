import { redirect } from 'next/navigation';
import Link from 'next/link';
import { hasMentorshipPurchase } from '@/features/hotmart/server/mentorship-purchase';
import { MENTORSHIP_PATH, MENTORSHIP_TITLE } from '@/features/sll/mentorship';
import { BrandCard } from '@/components/brand/brand-card';
import { CardHeading } from '@/components/brand/card-heading';
import { Button } from '@/components/ui/button';
import type { ProductId } from '@/config/products';
import { HOTMART_PURCHASES_URL } from '@/config/hotmart';
import { hasAdminRole } from '@/lib/account-roles';
import { CenteredMemberPage } from '@/features/member/components/area-shell';
import { MemberSidebar } from '@/features/member/components/member-sidebar';
import { ProductChooser } from '@/features/products/components/product-chooser';
import { chooserHeadline, type ProductStatus } from '@/features/products/chooser';
import { getBrand } from '@/features/brand/server/brand';
import { getStoreOverview } from '@/features/loja-pronta/server/overview';
import { automaticStoreChooserCard, storeChooserCard } from '@/features/loja-pronta/store-card';
import { peekJourneyStep } from '@/features/automatic-store/server/flow';
import { greetingName } from '@/features/products/names';
import { PRODUCTS, ZE_MAURO_PRODUCT } from '@/features/products/catalog';
import { requireStudent } from '@/features/products/server/access';
import { StaffVisitBanner } from '@/features/staff/server/staff-visit-banner';
import { listLegacyStoresForUser } from '@/features/legacy-stores/server/queries';
import { getStudentExperience } from '@/features/sll/server/experience';
import { hasMentorshipReviewAccess } from '@/features/sll/server/mentorship-review-access';
import { getCourseShortcut } from '@/features/sll/server/course-shortcut';
import { getAssistedDeliveryStatus } from '@/features/loja-pronta/server/assisted-delivery';
import { canUseShopee } from '@/features/shopee/authorization';
import { getShopeeConfiguration } from '@/features/shopee/server/client';
import { cn } from '@/lib/utils';

type ProductLobbyProps = {
  /** Outside Pri's SLL, only the home page skips the menu for a single product. */
  enterSingleProduct?: boolean;
};

/** Entry point for the member home and the brand link. */
export async function ProductLobby({ enterSingleProduct = false }: ProductLobbyProps) {
  const { session, products, lastArea } = await requireStudent(enterSingleProduct ? '/' : '/menu');
  const experience = products.includes('sll') ? await getStudentExperience(session.user.id) : null;

  if (experience?.expert === 'pri') {
    redirect(PRODUCTS.sll.path);
  }

  const mentorshipAccess =
    (await hasMentorshipPurchase(session.user.id)) ||
    (await hasMentorshipReviewAccess(session.user.id));
  const course = experience ? ZE_MAURO_PRODUCT : undefined;
  const [onlyProduct] = products;

  if (enterSingleProduct && mentorshipAccess && !onlyProduct) {
    redirect(MENTORSHIP_PATH);
  }

  if (enterSingleProduct && !mentorshipAccess && products.length === 1 && onlyProduct) {
    redirect(onlyProduct === 'sll' && course ? course.path : PRODUCTS[onlyProduct].path);
  }

  const { user } = session;
  const name = greetingName(user);
  const canModerate = !session.session.impersonatedBy && hasAdminRole(user.role);
  const memberNavigation =
    products.length > 0 || canModerate ? (
      <MemberSidebar
        current="areas"
        hasStore={products.includes('loja-pronta')}
        course={course}
        canModerate={canModerate}
      />
    ) : undefined;

  if (products.length === 0 && !mentorshipAccess) {
    return (
      <>
        <StaffVisitBanner />
        <CenteredMemberPage account={user} memberNavigation={memberNavigation}>
          <BrandCard expression="happy" compact>
            <CardHeading
              title="Seu acesso ainda não foi liberado"
              description="Confira se você entrou com o mesmo email que usou na compra. Se a compra estiver aprovada e o acesso ainda não aparecer, peça ajuda."
            />
            {/* Link comum (recarrega a página): funciona sem JavaScript. */}
            <Button asChild>
              {/* Recarregar é necessário para consultar um acesso recém-liberado, sem o cache da navegação. */}
              {/* oxlint-disable-next-line next/no-html-link-for-pages */}
              <a href="/menu">Verificar de novo</a>
            </Button>
            <Button asChild variant="soft">
              <a href={HOTMART_PURCHASES_URL} target="_blank" rel="noreferrer">
                Conferir minha compra na Hotmart
                <span className="sr-only"> (abre em outra aba)</span>
              </a>
            </Button>
            <Button asChild variant="link">
              <Link href="/suporte/acesso#whatsapp-alternatives">Pedir ajuda com o acesso</Link>
            </Button>
          </BrandCard>
        </CenteredMemberPage>
      </>
    );
  }

  const [store, courseShortcut] = await Promise.all([
    products.includes('loja-pronta') ? storeCard(user) : undefined,
    experience ? getCourseShortcut(experience.expert) : undefined,
  ]);
  const status: Partial<Record<ProductId, ProductStatus>> = {
    ...(courseShortcut ? { sll: courseShortcut } : {}),
    ...(store ? { 'loja-pronta': store.status } : {}),
  };
  const { primary, description } = chooserHeadline({
    store,
    lastArea,
    hasSllAccess: products.includes('sll'),
  });

  return (
    <>
      <StaffVisitBanner />
      <CenteredMemberPage
        account={user}
        wide={products.length > 1}
        memberNavigation={memberNavigation}
      >
        <div
          className={cn('mb-auto sm:mb-0', products.length < 2 && 'mx-auto w-full max-w-[512px]')}
        >
          <header className="mb-6 sm:mb-7">
            <CardHeading
              className="mb-0 text-start short:mb-0 [&_h1]:wrap-anywhere"
              title={name ? `Oi, ${name}!` : 'Pra onde vamos?'}
              description={
                course ? description.replace('o SLL', 'o curso do Zé Mauro') : description
              }
            />
          </header>
          {products.length ? (
            <ProductChooser
              products={products}
              lastArea={lastArea}
              status={status}
              primary={primary}
              course={course}
            />
          ) : null}
          {mentorshipAccess ? (
            <Button
              asChild
              variant={products.length ? 'soft' : 'default'}
              className={products.length ? 'mt-4' : undefined}
            >
              <Link href={MENTORSHIP_PATH}>{MENTORSHIP_TITLE}</Link>
            </Button>
          ) : null}
        </div>
      </CenteredMemberPage>
    </>
  );
}

/** O cartão da Loja Pronta, com a mesma regra do painel pro logo que falta. */
async function storeCard({ id: userId, role }: { id: string; role?: string | null | undefined }) {
  // Caminho automático ligado: o cartão segue /minha-loja, para onde o clique leva.
  const automaticStep = await peekJourneyStep(userId);
  if (automaticStep !== null) return automaticStoreChooserCard(automaticStep);

  const [{ phase, conversation }, brand, previousStores] = await Promise.all([
    getStoreOverview(userId),
    getBrand(userId),
    listLegacyStoresForUser(userId),
  ]);

  if (previousStores.length && phase === 1 && conversation === 'nao-comecou') {
    return {
      status: {
        caption: 'Lojas anteriores',
        label: `${previousStores.length} ${previousStores.length === 1 ? 'loja salva' : 'lojas salvas'}`,
        detail: 'Veja as entregas registradas, os dados das lojas e os produtos.',
        cta: 'Ver minhas lojas',
      },
      waitsOnStudent: true,
      inPreparation: false,
    };
  }

  const deliveryStatus = brand.logoImage
    ? await getAssistedDeliveryStatus(userId, phase)
    : undefined;
  return storeChooserCard(phase, {
    logoExhausted: brand.logoStatus === 'exhausted',
    conversation,
    deliveryStatus,
    connectionOpen: phase === 4 && canUseShopee(getShopeeConfiguration(), userId, role),
  });
}
