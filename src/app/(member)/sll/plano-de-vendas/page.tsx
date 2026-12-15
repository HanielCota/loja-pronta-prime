import type { Metadata } from 'next';
import { requireProduct } from '@/features/products/server/access';
import { requireSllNewArea } from '@/features/sll/server/new-area';
import { getFirstSllPublishedTrack } from '@/features/sll/server/catalog';
import { getSllPlanIntake } from '@/features/sll/server/plan';
import { splitPlanModules } from '@/features/sll/plan-modules';
import { SllProgress } from '@/features/sll/components/sll-progress';
import { SllStage2Pilot } from '@/features/sll/components/sll-stage2-pilot';
import { Button } from '@/components/ui/button';
import { JourneyPageHeader, journeyCard } from '@/features/sll/components/sll-journey-parts';

export const metadata: Metadata = { title: 'Plano de vendas · SLL' };

const storeOptions = [
  { value: 'nova', title: 'Minha loja é nova', hint: 'Acabei a Missão 1' },
  { value: 'historico', title: 'Minha loja já tem histórico', hint: 'Já vendo há um tempo' },
] as const;

/**
 * Tela 6 do roteiro: a antiga Etapa 2, com o mesmo conteúdo e o nome novo, logo abaixo de Minha
 * jornada no menu. Não fica bloqueada: quem já tem loja pode começar por aqui.
 */
export default async function SllSalesPlanPage() {
  await requireSllNewArea();
  const { session } = await requireProduct('sll');
  const [track, planIntake] = await Promise.all([
    getFirstSllPublishedTrack('method'),
    getSllPlanIntake(session.user.id),
  ]);
  const stage = track?.stages.find((item) => item.slug === 'etapa-2');
  const completedCount = stage?.access?.completedCount ?? 0;
  const totalCount = stage?.access?.totalCount ?? 0;
  const lessonsById = new Map(
    (track?.stages ?? [])
      .flatMap((item) => item.modules.flatMap((module) => module.lessons))
      .map((lesson) => [lesson.id, { id: lesson.id, title: lesson.title }]),
  );
  const { requiredModules, optionalLessons } = splitPlanModules(
    (stage?.modules ?? []).map((module) => ({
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
  const optionalModule = stage?.modules.find((module) => module.slug === 'acoes-complementares');

  return (
    <>
      <JourneyPageHeader
        crumbs={[{ label: 'Plano de vendas' }]}
        title="Plano de vendas: o que fazer depois da loja pronta"
      />
      <section className={journeyCard} aria-label="Progresso do plano de vendas">
        <p className="text-body text-pretty text-foreground">
          Saiba o que priorizar na sua loja e siga o passo a passo de cada ação.
        </p>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <SllProgress
              label="Ações do plano de vendas"
              completed={completedCount}
              total={totalCount}
            />
          </div>
          <p className="shrink-0 text-sm text-muted-foreground">
            {completedCount} de {totalCount} ações
          </p>
        </div>
      </section>
      <section className={journeyCard} aria-labelledby="sales-plan-title">
        <h2 id="sales-plan-title" className="text-title font-semibold">
          Seu plano de ação
        </h2>
        <p className="text-body text-pretty text-muted-foreground">
          Escolha um roteiro para uma loja nova ou acompanhe os dados de uma loja com histórico.
        </p>
        <form action="/sll/plano" method="get" className="flex flex-col gap-4">
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="sr-only">Como está a sua loja?</legend>
            {storeOptions.map((option) => (
              <label
                key={option.value}
                className="flex min-h-14 cursor-pointer flex-col rounded-2xl border border-border px-4 py-3 has-[:checked]:border-link has-[:checked]:ring-1 has-[:checked]:ring-link has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring forced-colors:border-[CanvasText] forced-colors:has-[:checked]:border-[Highlight]"
              >
                <input
                  type="radio"
                  name="loja"
                  value={option.value}
                  defaultChecked={option.value === 'nova'}
                  className="sr-only"
                />
                <span className="text-body font-semibold text-foreground">{option.title}</span>
                <span className="text-sm text-muted-foreground">{option.hint}</span>
              </label>
            ))}
          </fieldset>
          <Button size="inline" className="w-fit px-5" variant={planIntake ? 'soft' : 'default'}>
            Abrir meu plano
          </Button>
        </form>
      </section>
      {planIntake && track && stage ? (
        <SllStage2Pilot
          trackId={track.id}
          requiredModules={requiredModules}
          optionalModule={
            optionalLessons.length > 0
              ? { title: optionalModule?.title ?? 'Ações complementares', lessons: optionalLessons }
              : null
          }
          completedCount={completedCount}
          totalCount={totalCount}
          resumeLessonId={track.resumeLessonId}
          returnHref="/sll/plano-de-vendas"
        />
      ) : null}
    </>
  );
}
