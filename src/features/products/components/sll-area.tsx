import { greetingName } from '../names';
import { SllPage } from '@/features/sll/sll-area-shell';
import { SllNextStepCard } from './sll-cards';
import { SllDashboardStoreCard, SllToolShortcuts } from './sll-dashboard-shortcuts';
import type { SllStoreSummary } from '@/features/sll/store-overview';
import { SllBannerCarousel } from '@/features/sll/components/sll-banner-carousel';
import type { SllCopy } from '@/features/sll/copy';
import { chooseSllNextStep, type SllWelcomeProgress } from '@/features/sll/dashboard-next-step';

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
      title={`${firstVisit ? 'Boas-vindas' : 'Olá'}${name ? `, ${name}` : ''}! 👋`}
      titleClassName="sm:text-title-xl"
      intro={hasLessons ? copy.dashboardIntro : copy.dashboardEmptyIntro}
      beforeHeader={banners.length ? <SllBannerCarousel banners={banners} /> : undefined}
    >
      <div className="flex flex-col gap-8 [--dashboard-card-inset:--spacing(5)] sm:[--dashboard-card-inset:--spacing(6)]">
        <SllDashboardStoreCard summary={storeSummary} hasLojaPronta={hasLojaPronta} />
        <SllNextStepCard
          welcomeHref={welcomeHref}
          methodHref={methodHref}
          coursesHref={coursesHref}
          welcomeProgress={welcomeProgress}
          next={nextStep}
          copy={copy}
        />
        <SllToolShortcuts resources={resources} />
      </div>
    </SllPage>
  );
}
