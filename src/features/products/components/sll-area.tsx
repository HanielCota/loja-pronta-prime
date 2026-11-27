import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { greetingName } from '../names';
import { SllPage } from '@/features/sll/sll-area-shell';
import { SllNextStepCard } from './sll-cards';
import { SllDashboardStoreCard, SllToolShortcuts } from './sll-dashboard-shortcuts';
import type { SllStoreSummary } from '@/features/sll/store-overview';
import { SllBannerCarousel } from '@/features/sll/components/sll-banner-carousel';
import type { SllCopy } from '@/features/sll/copy';
import {
  chooseSllNextStep,
  sllNextStepLabel,
  type SllWelcomeProgress,
} from '@/features/sll/dashboard-next-step';

type SllAreaProps = {
  user: { name: string; email: string; preferredName?: string | null | undefined };
  /** Primeira visita nesta área: "Boas-vindas"; depois, "Oi". */
  firstVisit: boolean;
  /** Tem os dois produtos: o topo leva de volta pra escolha. */
  hasChoice: boolean;
  welcomeHref: string | null;
  methodHref: string | null;
  coursesHref: string | null;
  /** Aulas assistidas das boas-vindas, pra barra do destaque. */
  welcomeProgress: SllWelcomeProgress | null;
  /** Montagem e conexão da loja, a mesma leitura de Minhas Lojas. */
  storeSummary: SllStoreSummary;
  hasLojaPronta: boolean;
  /** Ferramentas publicadas, pros atalhos (só as que têm endereço viram link). */
  resources: Array<{
    id: string;
    slug: string;
    groupKey: string;
    title: string;
    href: string | null;
  }>;
  banners: Array<{
    id: string;
    label: string | null;
    title: string;
    description: string;
    buttonLabel: string;
    destination: string;
    imageAlt: string | null;
    imageVersion: string | null;
  }>;
  copy: SllCopy;
};

/** SLL dashboard with a study action, store status, and published shortcuts. */
export function SllArea({
  user,
  firstVisit,
  hasChoice,
  welcomeHref,
  methodHref,
  coursesHref,
  welcomeProgress,
  storeSummary,
  hasLojaPronta,
  resources,
  banners,
  copy,
}: SllAreaProps) {
  const name = greetingName(user);
  const hasLessons = Boolean(welcomeHref || methodHref || coursesHref);
  const nextStep = chooseSllNextStep(
    [
      { id: 'welcome', href: welcomeHref },
      { id: 'method', href: methodHref },
      { id: 'courses', href: coursesHref },
    ],
    welcomeProgress,
  );

  return (
    <SllPage
      hasChoice={hasChoice}
      product="Sistema Loja Lucrativa (SLL)"
      title={`${firstVisit ? 'Boas-vindas' : 'Olá'}${name ? `, ${name}` : ''}!`}
      intro={hasLessons ? copy.dashboardIntro : copy.dashboardEmptyIntro}
      beforeHeader={
        banners.length ? (
          <SllBannerCarousel
            banners={banners}
            studyAction={
              nextStep ? { href: nextStep.href, label: sllNextStepLabel(nextStep) } : null
            }
          />
        ) : undefined
      }
    >
      <div className="@container/dashboard flex flex-col gap-6 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] [--dashboard-card-inset:--spacing(5)] sm:gap-8 sm:[--dashboard-card-inset:--spacing(6)]">
        <div className="grid gap-4 @min-[56rem]/dashboard:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <SllNextStepCard
            welcomeHref={welcomeHref}
            methodHref={methodHref}
            coursesHref={coursesHref}
            welcomeProgress={welcomeProgress}
            next={nextStep}
            copy={copy}
          />
          <SllDashboardStoreCard summary={storeSummary} hasLojaPronta={hasLojaPronta} />
        </div>
        <SllToolShortcuts resources={resources} />
      </div>
      <Button
        asChild
        size="inline"
        className="fixed right-[calc(1rem+env(safe-area-inset-right,0px))] bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-20 min-h-12 w-12 shadow-card motion-reduce:transition-none sm:w-auto sm:px-4 [html:has(&)]:scroll-pb-[calc(5rem+env(safe-area-inset-bottom,0px))]"
      >
        <Link href="/perfil#suporte">
          <MessageCircle aria-hidden="true" className="size-6" />
          <span className="sr-only sm:not-sr-only">Suporte</span>
        </Link>
      </Button>
    </SllPage>
  );
}
