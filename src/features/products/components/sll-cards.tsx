import type { ReactNode } from 'react';
import { ArrowRight, Check, ChevronRight, CirclePlay, GraduationCap, LockIcon } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { panelCard } from '@/features/member/components/area-shell';
import type { SllCopy } from '@/features/sll/copy';
import {
  chooseSllNextStep,
  type SllNextStep,
  type SllPathStepId,
  type SllWelcomeProgress,
} from '@/features/sll/dashboard-next-step';

type PathStep = {
  id: SllPathStepId;
  href: string | null;
  title: string;
  detail: string;
};

const NEXT_STEP_LABEL: Record<SllNextStep['mode'], string> = {
  start: 'Começar',
  continue: 'Continuar',
  review: 'Rever as aulas',
  open: 'Abrir',
};

const OPEN_LABEL: Record<SllPathStepId, string> = {
  welcome: 'Abrir',
  method: 'Ver o método',
  courses: 'Ver os cursos',
};

function nextStepLabel(step: SllNextStep): string {
  if (step.mode === 'open') return OPEN_LABEL[step.id];
  return NEXT_STEP_LABEL[step.mode];
}

const rowLinkClass =
  'group flex h-full min-h-16 items-center gap-3 rounded-2xl px-3 py-2 outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid motion-safe:transition-colors motion-safe:duration-150';

function RowIcon({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid size-10 shrink-0 place-items-center rounded-xl [&_svg]:size-5',
        muted ? 'bg-muted text-muted-foreground' : 'bg-primary-soft text-link',
      )}
    >
      {children}
    </span>
  );
}

function RowText({ title, detail }: { title: ReactNode; detail: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="text-body font-semibold text-foreground">{title}</span>
      {detail ? (
        <span className="text-body text-pretty text-muted-foreground">{detail}</span>
      ) : null}
    </span>
  );
}

const rowChevron = (
  <ChevronRight
    aria-hidden="true"
    className="size-5 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-150 group-hover:motion-safe:translate-x-0.5"
  />
);

/** Barra de progresso real das boas-vindas; o texto ao lado diz o mesmo pra quem não vê a barra. */
function WelcomeProgress({ progress }: { progress: SllWelcomeProgress }) {
  // Contagem fora do esperado (mais assistidas que o total) não estoura a barra.
  const percent = Math.min(
    100,
    Math.max(0, Math.round((progress.completed / progress.total) * 100)),
  );
  return (
    <div className="flex max-w-md flex-col gap-2">
      <p className="text-sm text-muted-foreground tabular-nums">
        {progress.completed} de {progress.total} aulas assistidas
      </p>
      <div
        aria-hidden="true"
        className="h-1.5 overflow-hidden rounded-full bg-primary/20 forced-colors:border forced-colors:border-[CanvasText]"
      >
        <div
          className="h-full rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-500 motion-safe:ease-out forced-colors:bg-[Highlight]"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

function stepIcon(step: PathStep, welcomeDone: boolean) {
  if (!step.href) return <LockIcon />;
  if (step.id === 'welcome' && welcomeDone) return <Check />;
  if (step.id === 'courses') return <GraduationCap />;
  return <CirclePlay />;
}

/** Keep the alternate study paths grouped below the featured step. */
function OtherSteps({ steps, welcomeDone }: { steps: PathStep[]; welcomeDone: boolean }) {
  if (!steps.length) {
    return null;
  }

  return (
    <ol className="grid gap-1.5 px-[calc(var(--dashboard-card-inset)-var(--spacing)*3)] py-3 @min-[32rem]/study:grid-cols-2">
      {steps.map((step) => {
        const detail = step.id === 'welcome' && welcomeDone ? 'Concluída' : step.detail;

        return (
          <li key={step.id} className="min-w-0">
            {step.href ? (
              <Link className={rowLinkClass} href={step.href}>
                <RowIcon>{stepIcon(step, welcomeDone)}</RowIcon>
                <RowText title={step.title} detail={detail} />
                {rowChevron}
              </Link>
            ) : (
              <div className="flex min-h-16 items-center gap-3 px-3 py-2">
                <RowIcon muted>{stepIcon(step, welcomeDone)}</RowIcon>
                <RowText title={step.title} detail="Em breve" />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Feature the next study step and keep the other course paths in the same card.
 */
export function SllNextStepCard({
  welcomeHref,
  methodHref,
  coursesHref,
  welcomeProgress,
  copy,
}: {
  welcomeHref: string | null;
  methodHref: string | null;
  coursesHref: string | null;
  welcomeProgress: SllWelcomeProgress | null;
  copy: SllCopy;
}) {
  const steps: PathStep[] = [
    {
      id: 'welcome',
      href: welcomeHref,
      title: copy.dashboardWelcomeTitle,
      detail: copy.dashboardWelcomeDetail,
    },
    {
      id: 'method',
      href: methodHref,
      title: copy.dashboardMethodTitle,
      detail: copy.dashboardMethodDetail,
    },
    {
      id: 'courses',
      href: coursesHref,
      title: copy.dashboardCoursesTitle,
      detail: copy.dashboardCoursesDetail,
    },
  ];
  const next = chooseSllNextStep(steps, welcomeProgress);
  const current = steps.find((step) => step.id === next?.id) ?? null;
  const others = steps.filter((step) => step.id !== current?.id);
  const welcomeDone = Boolean(
    welcomeProgress &&
    welcomeProgress.total > 0 &&
    welcomeProgress.completed >= welcomeProgress.total,
  );
  const showProgress =
    next?.id === 'welcome' && next.mode !== 'review' && welcomeProgress && welcomeProgress.total;

  return (
    <section
      aria-labelledby="seu-caminho"
      className={cn(panelCard, '@container/study min-w-0 gap-0 p-0 sm:p-0')}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-5 rounded-t-card bg-primary-soft p-(--dashboard-card-inset)">
        <div className="flex items-start gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <h2 id="seu-caminho" className="text-body font-semibold wrap-anywhere text-link">
              {copy.dashboardPathTitle}
            </h2>
            <h3 className="text-title font-semibold text-balance wrap-anywhere text-foreground @min-[32rem]/study:text-title-lg">
              {current ? current.title : 'As aulas abrem em breve'}
            </h3>
            {current?.detail ? (
              <p className="max-w-[48ch] text-body text-pretty wrap-anywhere text-muted-foreground">
                {current.detail}
              </p>
            ) : null}
          </div>
          <span
            aria-hidden="true"
            className="hidden size-14 shrink-0 place-items-center rounded-2xl bg-card text-link @min-[24rem]/study:grid forced-colors:border forced-colors:border-[CanvasText] [&_svg]:size-7"
          >
            {current ? stepIcon(current, welcomeDone) : <GraduationCap />}
          </span>
        </div>
        {showProgress ? <WelcomeProgress progress={welcomeProgress} /> : null}
        {next && current ? (
          <Button asChild className="@min-[28rem]/study:w-fit @min-[28rem]/study:min-w-48">
            <Link href={next.href}>
              {nextStepLabel(next)}
              <span className="sr-only">: {current.title}</span>
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ) : null}
      </div>
      <OtherSteps steps={others} welcomeDone={welcomeDone} />
    </section>
  );
}
