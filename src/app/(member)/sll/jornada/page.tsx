import type { Metadata } from 'next';
import { cn } from '@/lib/utils';
import { requireSllNewArea } from '@/features/sll/server/new-area';
import { getSllJourney } from '@/features/sll/server/journey';
import {
  JourneyLessonList,
  JourneyPageHeader,
  JourneyProgress,
  MomentStrip,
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
    </>
  );
}
