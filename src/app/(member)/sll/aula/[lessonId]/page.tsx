import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { SllPage } from '@/features/sll/sll-area-shell';
import { SllLessonViewer } from '@/features/sll/components/sll-lesson-viewer';
import { getSllPublishedResources } from '@/features/sll/server/catalog';
import { getSllLessonViewer } from '@/features/sll/server/lesson-viewer';
import { safeSllReturnHref, sllLessonHref } from '@/features/sll/lesson-navigation';
import { SellBridgeAccessLink } from '@/features/sellbridge/server/access-link';
import { hasSllNewArea } from '@/features/sll/server/new-area';
import { getSllJourney } from '@/features/sll/server/journey';
import { findSllJourneyPlace, sllJourneyLessonHref } from '@/features/sll/journey';

export const metadata: Metadata = { title: 'Aula do SLL' };

/** Aula publicada do SLL, com acesso validado antes de carregar materiais. */
export default async function SllLessonPage({
  params,
  searchParams,
}: {
  params: Promise<{ lessonId: string }>;
  searchParams: Promise<{ voltar?: string | string[] }>;
}) {
  const { lessonId } = await params;
  const { voltar } = await searchParams;
  const returnHref = safeSllReturnHref(voltar);
  const data = await getSllLessonViewer(lessonId);
  if (!data) notFound();
  // Links antigos continuam abrindo a mesma aula, agora dentro da trilha de boas-vindas.
  if (data.track.kind === 'welcome') redirect(sllLessonHref('welcome', data.lesson.id));
  // Área nova: as aulas da jornada (incluindo as 2 de envio) abrem na tela nova.
  if (
    data.track.kind === 'method' &&
    (await hasSllNewArea()) &&
    findSllJourneyPlace((await getSllJourney()).journey, data.lesson.id)
  ) {
    redirect(sllJourneyLessonHref(data.lesson.id));
  }
  const isMethodLesson = data.track.kind === 'method';
  const isSupplierLesson =
    isMethodLesson && data.stage.slug === 'etapa-1' && data.module.slug === 'passo-2';
  const hasSupplierCatalog =
    isSupplierLesson &&
    data.stage.access.isUnlocked &&
    data.hasResources &&
    (await getSllPublishedResources()).some(
      (resource) => resource.slug === 'sellbridge' && resource.destination,
    );
  const context = isMethodLesson
    ? `Método › Etapa ${data.stage.number}${data.stage.slug === 'etapa-3' ? '' : ` › Passo ${data.module.number}`}`
    : 'Cursos complementares';
  // Só a Etapa 1 tem passos numerados, como no vídeo; a Etapa 2 é organizada por dias.
  const isNumberedStep = isMethodLesson && data.stage.slug === 'etapa-1';
  const defaultBackLink = isMethodLesson
    ? { href: `/sll/metodo/etapa/${data.stage.id}`, label: 'Voltar às aulas da etapa' }
    : { href: `/sll/cursos/${data.track.slug}`, label: 'Voltar às aulas do curso' };
  const isLibraryReturn = Boolean(returnHref?.includes('#library-lesson-'));

  return (
    <SllPage
      hasChoice={data.hasChoice}
      title={isMethodLesson ? data.module.title : data.track.title}
      context={context}
      eyebrow={isNumberedStep ? `Passo ${data.module.number} de ${data.module.count}` : undefined}
      backLink={
        returnHref
          ? {
              href: returnHref,
              label: isLibraryReturn ? 'Voltar à biblioteca' : 'Voltar ao plano',
            }
          : defaultBackLink
      }
    >
      <SllLessonViewer
        key={data.lesson.id}
        data={{ ...data, returnHref }}
        hasSupplierCatalog={hasSupplierCatalog}
      />
      {isSupplierLesson && data.stage.access.isUnlocked ? <SellBridgeAccessLink /> : null}
      {/* Lesson help uses the same WhatsApp contacts as the profile. */}
      <p className="text-body text-muted-foreground">
        Problema com esta aula?{' '}
        <Link
          href="/perfil#suporte"
          className="inline-flex min-h-11 items-center font-semibold text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Fale com o suporte
        </Link>
      </p>
    </SllPage>
  );
}
