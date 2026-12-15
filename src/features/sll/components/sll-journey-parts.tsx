import type { ReactNode } from 'react';
import Link from 'next/link';
import { Check, ChevronRight, Play } from 'lucide-react';
import { panelCard } from '@/features/member/components/area-shell';
import { cn } from '@/lib/utils';
import {
  formatJourneyMinutes,
  sllJourneyLessonHref,
  type SllJourney,
  type SllJourneyLesson,
  type SllJourneyStep,
} from '../journey';

/** Cartão compacto das telas da jornada: o mesmo cartão do SLL, com respiro menor. */
export const journeyCard = cn(panelCard, 'gap-3 p-4 sm:p-5');
export const journeyLinkClass =
  'rounded-md font-semibold text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/** Trilha curta acima do título ("Minha jornada · Missão 1"), em roxo. */
export function JourneyPageHeader({
  crumbs,
  title,
  intro,
  titleId,
}: {
  crumbs: Array<{ label: string; href?: string }>;
  title: string;
  intro?: string;
  /** Pra uma seção da página se nomear pelo título (aria-labelledby). */
  titleId?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <nav aria-label="Você está em">
        <ol className="flex flex-wrap items-center gap-x-1.5 text-sm font-semibold text-link">
          {crumbs.map((crumb, index) => (
            <li key={`${crumb.label}-${index}`} className="flex items-center gap-1.5">
              {index > 0 ? <ChevronRight aria-hidden="true" className="size-4 shrink-0" /> : null}
              {crumb.href ? (
                <Link
                  href={crumb.href}
                  className={cn(journeyLinkClass, 'inline-flex min-h-11 items-center')}
                >
                  {crumb.label}
                </Link>
              ) : (
                <span aria-current={index === crumbs.length - 1 ? 'page' : undefined}>
                  {crumb.label}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <h1 id={titleId} className="text-title font-bold text-balance sm:text-title-lg">
        {title}
      </h1>
      {intro ? (
        <p className="max-w-[60ch] text-body text-pretty text-muted-foreground">{intro}</p>
      ) : null}
    </div>
  );
}

/** Barra roxa da missão, com a contagem ao lado ("3 de 13 aulas"). */
export function JourneyProgress({ journey }: { journey: SllJourney }) {
  return (
    <div className="flex items-center gap-3">
      <progress
        aria-label="Progresso da Missão 1"
        aria-valuetext={`${journey.completedLessons} de ${journey.totalLessons} aulas concluídas`}
        className="block h-2 min-w-0 flex-1 appearance-none overflow-hidden rounded-full border-0 bg-progress-track forced-colors:border forced-colors:border-[CanvasText] [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-link forced-colors:[&::-moz-progress-bar]:bg-[Highlight] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-progress-track [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-link motion-safe:[&::-webkit-progress-value]:transition-[width] motion-safe:[&::-webkit-progress-value]:duration-300 forced-colors:[&::-webkit-progress-value]:bg-[Highlight]"
        max={journey.totalLessons || 1}
        value={journey.completedLessons}
      >
        {journey.completedLessons} de {journey.totalLessons} aulas
      </progress>
      <p className="shrink-0 text-sm text-muted-foreground">
        {journey.completedLessons} de {journey.totalLessons} aulas
      </p>
    </div>
  );
}

export function StepBadge({ status }: { status: SllJourneyStep['status'] }) {
  if (status === 'pending') return null;
  return (
    <span
      className={cn(
        'inline-flex w-fit shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold tracking-wide uppercase forced-colors:border forced-colors:border-[CanvasText]',
        status === 'done' ? 'bg-progress/15 text-progress-text' : 'bg-primary-soft text-link',
      )}
    >
      {status === 'done' ? 'Concluído' : 'Você está aqui'}
    </span>
  );
}

/** ✓ feita, ▶ a da vez, número nas que faltam. */
function LessonMarker({
  lesson,
  number,
  active,
}: {
  lesson: SllJourneyLesson;
  number: number;
  active: boolean;
}) {
  if (lesson.completed) {
    return (
      <span className="flex w-5 shrink-0 justify-center text-progress-text">
        <Check aria-hidden="true" className="size-4" />
        <span className="sr-only">Concluída:</span>
      </span>
    );
  }
  if (active) {
    return (
      <span className="flex w-5 shrink-0 justify-center text-link">
        <Play aria-hidden="true" className="size-3.5 fill-current" />
        <span className="sr-only">Aula da vez:</span>
      </span>
    );
  }
  return (
    <span className="w-5 shrink-0 text-center text-sm text-muted-foreground tabular-nums">
      {number}
    </span>
  );
}

/** As aulas de um passo, cada uma abrindo a tela da aula. */
export function JourneyLessonList({
  lessons,
  activeLessonId,
}: {
  lessons: SllJourneyLesson[];
  /** A aula destacada: a aberta (na aula) ou a da vez (na jornada). */
  activeLessonId: string | null;
}) {
  return (
    <ol className="flex flex-col gap-0.5">
      {lessons.map((lesson, index) => {
        const active = lesson.id === activeLessonId;
        return (
          <li key={lesson.id}>
            <Link
              href={sllJourneyLessonHref(lesson.id)}
              aria-current={active ? 'step' : undefined}
              className={cn(
                'flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5 text-sm text-foreground outline-none hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-safe:transition-colors',
                active && 'bg-primary-soft font-semibold text-link hover:bg-primary-soft',
              )}
            >
              <LessonMarker lesson={lesson} number={index + 1} active={active} />
              <span className="min-w-0 flex-1 wrap-anywhere">{lesson.title}</span>
              {lesson.durationMinutes ? (
                <span className="shrink-0 text-sm font-normal text-muted-foreground">
                  {formatJourneyMinutes(lesson.durationMinutes)}
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/** "Momento Soberana: …", o vídeo de mentalidade que vem depois de cada passo. */
export function MomentStrip({ step }: { step: SllJourneyStep }) {
  if (step.moment.lessons.length === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 border-s-4 border-warning ps-3 text-sm text-foreground forced-colors:border-[CanvasText]">
      <span className="font-bold text-warning">Momento Soberana:</span>
      {step.moment.lessons.map((lesson, index) => (
        <span key={lesson.id} className="flex items-center gap-2">
          {index > 0 ? <span aria-hidden="true">·</span> : null}
          <Link
            href={sllJourneyLessonHref(lesson.id)}
            className="inline-flex min-h-11 items-center rounded-md underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {lesson.title}
          </Link>
        </span>
      ))}
    </p>
  );
}

export function SideCard({
  title,
  titleId,
  children,
}: {
  title: string;
  titleId: string;
  children: ReactNode;
}) {
  return (
    <section className={journeyCard} aria-labelledby={titleId}>
      <h2 id={titleId} className="text-body font-semibold text-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** As 2 aulas de envio, para quando chegar o primeiro pedido. */
export function FirstOrderCard({
  journey,
  compact = false,
}: {
  journey: SllJourney;
  compact?: boolean;
}) {
  if (journey.orderLessons.length === 0) return null;
  return (
    <SideCard title="Chegou seu primeiro pedido?" titleId="first-order-title">
      {compact ? (
        <p className="text-sm text-muted-foreground">
          As 2 aulas de envio estão em{' '}
          <Link href="/sll/jornada" className={journeyLinkClass}>
            Minha jornada
          </Link>{' '}
          e na{' '}
          <Link href="/sll/biblioteca#pedido" className={journeyLinkClass}>
            Biblioteca › Pedido
          </Link>
          .
        </p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {journey.orderLessons.map((lesson) => (
            <li key={lesson.id}>
              <Link
                href={sllJourneyLessonHref(lesson.id)}
                className="inline-flex min-h-11 items-center rounded-md text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {lesson.label}
                {lesson.durationMinutes ? ` (${formatJourneyMinutes(lesson.durationMinutes)})` : ''}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SideCard>
  );
}
