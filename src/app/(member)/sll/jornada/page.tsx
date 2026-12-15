import type { Metadata } from 'next';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { requireSllNewArea } from '@/features/sll/server/new-area';
import { getSllJourney } from '@/features/sll/server/journey';
import {
  FirstOrderCard,
  JourneyLessonList,
  JourneyPageHeader,
  JourneyProgress,
  MomentStrip,
  SideCard,
  StepBadge,
  journeyCard,
} from '@/features/sll/components/sll-journey-parts';

export const metadata: Metadata = { title: 'Minha jornada · SLL' };

/** Tela 2 do roteiro: 4 passos, 13 aulas e um Momento Soberana depois de cada passo. */
export default async function SllJourneyPage() {
  await requireSllNewArea();
  const { journey } = await getSllJourney();

  return (
    <>
      <JourneyPageHeader
        crumbs={[{ label: 'Minha jornada · Missão 1' }]}
        title="Sua loja no ar em 4 passos"
      />
      <JourneyProgress journey={journey} />
      <div className="@container/journey">
        <div className="grid items-start gap-5 @min-[48rem]/journey:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
          <section aria-label="Passos da Missão 1" className="flex min-w-0 flex-col gap-3">
            {journey.steps.map((step) => (
              <div key={step.number} className="flex flex-col gap-3">
                <article
                  aria-labelledby={`step-${step.number}-title`}
                  className={cn(
                    journeyCard,
                    step.status === 'current' && 'ring-2 ring-link forced-colors:ring-[Highlight]',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2
                      id={`step-${step.number}-title`}
                      className="text-body font-semibold text-balance text-link"
                    >
                      Passo {step.number} · {step.title}
                    </h2>
                    <StepBadge status={step.status} />
                  </div>
                  <JourneyLessonList
                    lessons={step.lessons}
                    activeLessonId={step.status === 'current' ? journey.currentLessonId : null}
                  />
                </article>
                <MomentStrip step={step} />
              </div>
            ))}
          </section>
          <div className="flex min-w-0 flex-col gap-5">
            <FirstOrderCard journey={journey} />
            <SideCard title="Depois do Passo 4" titleId="after-step-4-title">
              <p className="text-sm text-muted-foreground">
                <Link
                  href="/sll/plano-de-vendas"
                  className="rounded-md text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Plano de vendas: o que fazer nas próximas semanas
                </Link>
              </p>
            </SideCard>
          </div>
        </div>
      </div>
    </>
  );
}
