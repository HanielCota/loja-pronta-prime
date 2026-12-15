import type { Metadata } from 'next';
import Link from 'next/link';
import { requireSllNewArea } from '@/features/sll/server/new-area';
import { getSllJourney } from '@/features/sll/server/journey';
import { getSllPublishedCourse } from '@/features/sll/server/catalog';
import { sllLessonHref } from '@/features/sll/lesson-navigation';
import { formatJourneyMinutes, sllJourneyLessonHref } from '@/features/sll/journey';
import { JourneyPageHeader, SideCard } from '@/features/sll/components/sll-journey-parts';

export const metadata: Metadata = { title: 'Mentalidade Soberana · SLL' };

const rowClass =
  'flex min-h-11 items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-sm text-foreground outline-none hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-safe:transition-colors';

/**
 * Tela 7 do roteiro: tudo o que a Pri gravou sobre mentalidade num lugar só. Os 5 Momentos
 * Soberana (que ficavam no "Comece aqui") e a Trilha Blindada, que saiu de Cursos complementares.
 */
export default async function SllMindsetPage() {
  await requireSllNewArea();
  const [{ journey }, blindada] = await Promise.all([
    getSllJourney(),
    getSllPublishedCourse('mentalidade-blindada'),
  ]);
  const blindadaLessons =
    blindada?.stages.flatMap((stage) => stage.modules.flatMap((module) => module.lessons)) ?? [];
  const blindadaMinutes = blindadaLessons.reduce(
    (total, lesson) => total + (lesson.durationMinutes ?? 0),
    0,
  );
  const welcome = journey.welcomeMessage;

  return (
    <>
      <JourneyPageHeader
        crumbs={[{ label: 'Mentalidade Soberana' }]}
        title="Mentalidade: tudo o que a Pri gravou sobre isso, num lugar só"
      />
      <div className="@container/mindset">
        <div className="grid items-start gap-5 @min-[48rem]/mindset:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-5">
            <SideCard title="Momentos Soberana da sua jornada" titleId="moments-title">
              <p className="-mt-2 text-sm text-muted-foreground">
                Os 5 vídeos que aparecem depois de cada passo da jornada
              </p>
              <ul className="flex flex-col divide-y divide-border forced-colors:divide-[CanvasText]">
                {journey.steps.flatMap((step) =>
                  step.moment.lessons.map((lesson) => (
                    <li key={lesson.id}>
                      <Link href={sllJourneyLessonHref(lesson.id)} className={rowClass}>
                        <span className="min-w-0">{lesson.title}</span>
                        <span className="shrink-0 text-muted-foreground">
                          depois do Passo {step.number}
                        </span>
                      </Link>
                    </li>
                  )),
                )}
              </ul>
            </SideCard>
            {welcome ? (
              <SideCard title="Mensagem da Pri" titleId="welcome-message-title">
                <Link href={sllJourneyLessonHref(welcome.id)} className={rowClass}>
                  <span className="min-w-0">
                    {welcome.title}
                    {welcome.durationMinutes
                      ? ` · ${formatJourneyMinutes(welcome.durationMinutes)}`
                      : ''}
                  </span>
                </Link>
              </SideCard>
            ) : null}
          </div>
          {blindada ? (
            <SideCard title={blindadaTitle(blindada.title)} titleId="blindada-title">
              <p className="-mt-2 text-sm text-muted-foreground">
                Mentalidade, propósito e fé · {blindadaLessons.length}{' '}
                {blindadaLessons.length === 1 ? 'aula' : 'aulas'}
                {blindadaMinutes ? ` · ${formatJourneyMinutes(blindadaMinutes)}` : ''}
              </p>
              <ol className="flex flex-col">
                {blindadaLessons.map((lesson, index) => (
                  <li key={lesson.id}>
                    <Link
                      href={sllLessonHref('complementary_course', lesson.id)}
                      className={rowClass}
                    >
                      <span className="flex min-w-0 items-baseline gap-3">
                        <span className="w-5 shrink-0 text-end text-muted-foreground tabular-nums">
                          {index + 1}
                        </span>
                        <span className="min-w-0">{lesson.title}</span>
                      </span>
                      {lesson.durationMinutes ? (
                        <span className="shrink-0 text-muted-foreground">
                          {formatJourneyMinutes(lesson.durationMinutes)}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ol>
            </SideCard>
          ) : null}
        </div>
      </div>
    </>
  );
}

/** O roteiro chama o curso de "Trilha Blindada de Mim Mesma". */
function blindadaTitle(title: string) {
  return /blindada/i.test(title) ? 'Trilha Blindada de Mim Mesma' : title;
}
