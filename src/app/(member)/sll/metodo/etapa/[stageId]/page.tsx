import type { Metadata } from 'next';
import Link from 'next/link';
import { BookOpen, Check, ChevronRight, Circle, LockKeyhole } from 'lucide-react';
import { notFound, redirect } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { panelCard } from '@/features/member/components/area-shell';
import { SllPage } from '@/features/sll/sll-area-shell';
import { SllKnowledgeLibrary } from '@/features/sll/components/sll-knowledge-library';
import { getSllMethodTrackForStage } from '@/features/sll/server/catalog';
import { requireProduct } from '@/features/products/server/access';
import { getSllCopy } from '@/features/sll/server/copy';
import { SllRowIcon } from '@/features/sll/components/sll-grouped-list';
import { cn } from '@/lib/utils';
import { SllProgress } from '@/features/sll/components/sll-progress';
import { SllStage2Pilot } from '@/features/sll/components/sll-stage2-pilot';
import { getSllStageCardState } from '@/features/sll/stage-card-state';
import { sllLessonHref } from '@/features/sll/lesson-navigation';
import { getSllPlanIntake } from '@/features/sll/server/plan';
import { libraryMaterialLabel } from '@/features/sll/material-format';
import { splitPlanModules } from '@/features/sll/plan-modules';
import { hasSllNewArea } from '@/features/sll/server/new-area';

/** Na área nova, cada etapa antiga abre a tela que ficou no lugar dela. */
const NEW_AREA_STAGE_PATHS: Partial<Record<string, string>> = {
  'etapa-1': '/sll/jornada',
  'etapa-2': '/sll/plano-de-vendas',
  'etapa-3': '/sll/biblioteca',
};

export const metadata: Metadata = { title: 'Etapa do Método SLL' };

/** Mostra os quatro passos da Etapa 1 e liga cada aula ao visualizador comum. */
export default async function MethodStagePage({
  params,
  searchParams,
}: {
  params: Promise<{ stageId: string }>;
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const [{ stageId }, { q }] = await Promise.all([params, searchParams]);
  const libraryQuery = typeof q === 'string' ? q.slice(0, 200) : '';
  const [{ session, products }, track, copy] = await Promise.all([
    requireProduct('sll'),
    getSllMethodTrackForStage(stageId),
    getSllCopy(),
  ]);
  const stage = track?.stages.find((item) => item.id === stageId);
  if (!track || !stage) notFound();
  const newAreaPath = NEW_AREA_STAGE_PATHS[stage.slug];
  if (newAreaPath && (await hasSllNewArea())) {
    redirect(
      stage.slug === 'etapa-3' && libraryQuery
        ? `${newAreaPath}?q=${encodeURIComponent(libraryQuery)}`
        : newAreaPath,
    );
  }
  const completedCount = stage.access?.completedCount ?? 0;
  const totalCount = stage.access?.totalCount ?? 0;
  const publishedLessonCount = stage.modules.reduce(
    (count, module) => count + module.lessons.length,
    0,
  );
  const stageState = getSllStageCardState({
    completedCount,
    totalCount,
    publishedLessonCount,
    isComplete: stage.access?.isComplete ?? false,
    isUnlocked: stage.access?.isUnlocked ?? false,
    lockMessage: stage.access?.lockMessage ?? null,
  });
  const lessonsById = new Map(
    track.stages
      .flatMap((item) => item.modules.flatMap((module) => module.lessons))
      .map((lesson) => [lesson.id, { id: lesson.id, title: lesson.title }]),
  );
  const planIntake = stage.slug === 'etapa-2' ? await getSllPlanIntake(session.user.id) : null;
  const { requiredModules, optionalLessons } = splitPlanModules(
    stage.modules.map((module) => ({
      id: module.id,
      slug: module.slug,
      title: module.title,
      lessons: module.lessons.map((lesson) => ({
        id: lesson.id,
        title: lesson.title,
        description: lesson.description,
        countsTowardProgress: lesson.countsTowardProgress,
        completed: Boolean(lesson.completedAt),
        relatedLesson: lesson.relatedLessonId
          ? (lessonsById.get(lesson.relatedLessonId) ?? null)
          : null,
      })),
    })),
  );
  const optionalModule = stage.modules.find((module) => module.slug === 'acoes-complementares');
  const optionalPlanModule =
    optionalLessons.length > 0
      ? {
          title: optionalModule?.title ?? 'Ações complementares',
          lessons: optionalLessons,
        }
      : null;

  return (
    <SllPage
      hasChoice={products.length > 1}
      title={stage.title}
      context={`Método › Etapa ${track.stages.indexOf(stage) + 1}`}
      eyebrow={`Etapa ${track.stages.indexOf(stage) + 1}`}
      intro={stage.description ?? undefined}
      backLink={{ href: '/sll/metodo', label: 'Voltar ao Método SLL' }}
    >
      {stageState.kind === 'preparing' ? (
        <section className={panelCard}>
          <BookOpen aria-hidden="true" className="size-6 text-muted-foreground" />
          <p className="mt-3 text-body text-pretty text-foreground">{stageState.message}</p>
        </section>
      ) : stageState.kind === 'locked' ? (
        <section className={panelCard}>
          <LockKeyhole aria-hidden="true" className="size-6 text-muted-foreground" />
          <p className="mt-3 text-body text-pretty text-foreground">{stageState.message}</p>
        </section>
      ) : (
        <section aria-label="Passos da etapa" className="flex flex-col gap-3">
          <div className="mb-3 flex flex-col gap-3 border-b border-border pb-4 forced-colors:border-[CanvasText]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
                {copy.stageProgressTitle}
              </h2>
              {stageState.showProgress ? (
                <p className="text-body text-foreground">{stageState.message}</p>
              ) : null}
            </div>
            {stageState.showProgress ? (
              <div>
                <SllProgress
                  label={copy.stageProgressTitle}
                  completed={completedCount}
                  total={totalCount}
                />
              </div>
            ) : (
              <p className="text-body text-pretty text-muted-foreground">{stageState.message}</p>
            )}
          </div>
          {stage.slug === 'etapa-3' ? (
            <SllKnowledgeLibrary
              key={libraryQuery}
              initialQuery={libraryQuery}
              stageId={stage.id}
              modules={stage.modules.map((module) => ({
                id: module.id,
                title: module.title,
                lessons: module.lessons.map((lesson) => ({
                  id: lesson.id,
                  title: lesson.title,
                  description: lesson.description,
                  durationMinutes: lesson.durationMinutes,
                  materialLabel: libraryMaterialLabel(lesson.blocks),
                  completed: Boolean(lesson.completedAt),
                })),
              }))}
            />
          ) : stage.slug === 'etapa-2' ? (
            <>
              <section className={panelCard} aria-labelledby="personal-plan-title">
                <h2 id="personal-plan-title" className="text-title font-semibold">
                  Seu plano de ação
                </h2>
                <p className="text-body text-muted-foreground">
                  Escolha um roteiro para uma loja nova ou acompanhe os dados de uma loja com
                  histórico. As ações do plano e as aulas guardam seu progresso separadamente.
                </p>
                {/* Com o plano de 7 dias logo abaixo, o roxo fica com o dia da vez. */}
                <Button asChild variant={planIntake ? 'soft' : 'default'}>
                  <Link href="/sll/plano">Abrir meu plano</Link>
                </Button>
              </section>
              {planIntake ? (
                <SllStage2Pilot
                  trackId={track.id}
                  requiredModules={requiredModules}
                  optionalModule={optionalPlanModule}
                  completedCount={completedCount}
                  totalCount={totalCount}
                  resumeLessonId={track.resumeLessonId}
                  returnHref={`/sll/metodo/etapa/${stage.id}`}
                />
              ) : null}
            </>
          ) : (
            stage.modules.map((module, moduleIndex) => {
              const requiredLessons = module.lessons.filter(
                (lesson) => lesson.countsTowardProgress,
              );
              const moduleCompletedCount = requiredLessons.filter(
                (lesson) => lesson.completedAt,
              ).length;
              const isModuleComplete =
                requiredLessons.length > 0 && moduleCompletedCount === requiredLessons.length;
              const lessonToOpen =
                module.lessons.find((lesson) => lesson.id === track.resumeLessonId) ??
                module.lessons.find((lesson) => !lesson.completedAt) ??
                module.lessons[0];

              return (
                <article
                  className={cn(panelCard, 'relative gap-3 p-4 sm:flex-row sm:items-center sm:p-4')}
                  key={module.id}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <SllRowIcon tone={isModuleComplete ? 'brand' : 'muted'}>
                      {isModuleComplete ? <Check /> : <Circle />}
                    </SllRowIcon>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-sm font-semibold tracking-wide text-link uppercase">
                        Passo {moduleIndex + 1} · {module.lessons.length}{' '}
                        {module.lessons.length === 1 ? 'aula' : 'aulas'}
                      </span>
                      <h3 className="text-body font-semibold wrap-anywhere text-foreground">
                        {module.title}
                      </h3>
                      {requiredLessons.length > 0 ? (
                        <span className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          <span className="min-w-0 flex-1">
                            <SllProgress
                              label={`Progresso do passo ${moduleIndex + 1}`}
                              completed={moduleCompletedCount}
                              total={requiredLessons.length}
                            />
                          </span>
                          <span className="text-sm text-muted-foreground">
                            {moduleCompletedCount} / {requiredLessons.length} concluídas
                          </span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                  {lessonToOpen ? (
                    <Button
                      asChild
                      size="inline"
                      variant="link"
                      className="w-fit shrink-0 after:absolute after:inset-0 after:rounded-card focus-visible:after:outline-2 focus-visible:after:outline-ring"
                    >
                      <Link href={sllLessonHref('method', lessonToOpen.id)}>
                        Abrir passo{' '}
                        <span className="sr-only">
                          {moduleIndex + 1}: {module.title}
                        </span>
                        <ChevronRight aria-hidden="true" />
                      </Link>
                    </Button>
                  ) : (
                    <p className="text-sm text-muted-foreground">Aulas em breve</p>
                  )}
                </article>
              );
            })
          )}
        </section>
      )}
    </SllPage>
  );
}
