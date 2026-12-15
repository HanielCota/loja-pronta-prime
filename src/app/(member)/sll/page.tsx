import type { Metadata } from 'next';
import { env } from '@/config/env';
import { PRODUCTS } from '@/features/products/catalog';
import { SllArea } from '@/features/products/components/sll-area';
import {
  getFirstSllPublishedTrack,
  getSllPublishedBanners,
  getSllPublishedResources,
  hasSllPublishedTracks,
} from '@/features/sll/server/catalog';
import { getSllStoreSummary } from '@/features/sll/server/store-overview';
import { resourceHref } from '@/features/sll/tools/catalog';
import { requireProduct } from '@/features/products/server/access';
import { getSllCopy } from '@/features/sll/server/copy';
import { hasSllResourceAccess } from '@/features/sll/server/resource-access';
import { sllLessonHref } from '@/features/sll/lesson-navigation';
import { redirect } from 'next/navigation';
import { getVisit } from '@/features/auth/server/session';
import { hasSllNewArea } from '@/features/sll/server/new-area';
import { getSllJourney } from '@/features/sll/server/journey';
import { SLL_JOURNEY_PATH, sllJourneyLessonHref } from '@/features/sll/journey';

export const metadata: Metadata = {
  title: PRODUCTS['sll'].title,
};

/** Área do produto: só pra quem tem o produto (os outros voltam pro início). */
export default async function Page() {
  const { session, products, firstVisit } = await requireProduct('sll');
  const hasLojaPronta = products.includes('loja-pronta');
  // Área nova: na primeira entrada, a aluna cai direto na aula “Comece por aqui”. A equipe em
  // visita não grava progresso, então vê o painel como ele está.
  const journey = (await hasSllNewArea()) ? (await getSllJourney()).journey : null;
  if (journey && !journey.started && journey.firstLessonId && !(await getVisit())) {
    redirect(sllJourneyLessonHref(journey.firstLessonId));
  }
  const resourceAccess = hasSllResourceAccess(session.user.id);
  const [welcome, method, courses, publishedBanners, copy, hasResources, resources, storeSummary] =
    await Promise.all([
      getFirstSllPublishedTrack('welcome'),
      hasSllPublishedTracks('method'),
      hasSllPublishedTracks('complementary_course'),
      getSllPublishedBanners(),
      getSllCopy(),
      resourceAccess,
      resourceAccess.then((granted) => (granted ? getSllPublishedResources() : [])),
      getSllStoreSummary(session.user, hasLojaPronta),
    ]);
  const appOrigin = new URL(env.BETTER_AUTH_URL).origin;
  const banners = hasResources
    ? publishedBanners
    : publishedBanners.filter(({ destination }) => {
        const url = new URL(destination, appOrigin);
        return (
          url.origin !== appOrigin ||
          (url.pathname !== '/sll/recursos' && !url.pathname.startsWith('/sll/recursos/'))
        );
      });
  const welcomeHref = welcome?.resumeLessonId
    ? sllLessonHref('welcome', welcome.resumeLessonId)
    : null;
  const welcomeProgress = welcome
    ? {
        completed: welcome.completedCount,
        total: welcome.totalCount,
        started: Boolean(welcome.currentLessonId),
      }
    : null;
  const methodHref = method ? '/sll/metodo' : null;
  const coursesHref = courses ? '/sll/cursos' : null;
  // Na área nova, o “Seu caminho” do painel segue a jornada e o Plano de vendas.
  const path = journey
    ? {
        welcomeHref: journey.currentLessonId
          ? sllJourneyLessonHref(journey.currentLessonId)
          : SLL_JOURNEY_PATH,
        welcomeProgress: {
          completed: journey.completedLessons,
          total: journey.totalLessons,
          started: journey.started,
        },
        methodHref: method ? '/sll/plano-de-vendas' : null,
        copy: {
          ...copy,
          dashboardWelcomeTitle: 'Minha jornada',
          dashboardWelcomeDetail: 'Sua loja no ar em 4 passos.',
          dashboardMethodTitle: 'Plano de vendas',
          dashboardMethodDetail: 'O que fazer depois da loja pronta.',
        },
      }
    : { welcomeHref, welcomeProgress, methodHref, copy };
  return (
    <SllArea
      user={session.user}
      firstVisit={firstVisit}
      hasChoice={products.length > 1}
      welcomeHref={path.welcomeHref}
      methodHref={path.methodHref}
      coursesHref={coursesHref}
      welcomeProgress={path.welcomeProgress}
      storeSummary={storeSummary}
      hasLojaPronta={hasLojaPronta}
      resources={resources.map((resource) => ({
        id: resource.id,
        slug: resource.slug,
        groupKey: resource.groupKey,
        title: resource.title,
        href: resourceHref(resource),
      }))}
      banners={banners}
      copy={path.copy}
    />
  );
}
