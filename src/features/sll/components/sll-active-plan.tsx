import Link from 'next/link';
import { ArrowDown, Check, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { STRATEGY_LABELS, type PlanAction, type Strategy } from '@/features/assistant/model';
import { markAssistantTask } from '@/features/assistant/server/actions';
import { panelCard } from '@/features/member/components/area-shell';
import { cn } from '@/lib/utils';
import { SllProgress } from './sll-progress';

export function SllActivePlan({
  planId,
  strategy,
  actions,
  completedIds,
}: {
  planId: string;
  strategy: Strategy;
  actions: readonly PlanAction[];
  completedIds: readonly string[];
}) {
  const ordered = actions.toSorted((first, second) => first.day - second.day);
  const completed = new Set(completedIds);
  const next = ordered.find((action) => !completed.has(action.id));
  const total = ordered.length;

  return (
    <section className={cn(panelCard, 'min-w-0 gap-6')} aria-labelledby="active-plan">
      <div className="flex flex-col gap-3">
        <h2 id="active-plan" className="text-title font-semibold text-balance">
          Sete dias · {STRATEGY_LABELS[strategy]}
        </h2>
        <p className="text-body text-pretty text-muted-foreground">
          {completed.size} de {total} ações concluídas.{' '}
          {next ? 'Siga no seu ritmo.' : 'Você concluiu seu plano.'}
        </p>
        <SllProgress label="Progresso do plano" completed={completed.size} total={total} />
        {next && next !== ordered[0] ? (
          <Button
            asChild
            variant="link"
            size="inline"
            className="w-fit max-w-full whitespace-normal"
          >
            <a href={`#plan-task-${next.id}`}>
              Ir para a próxima tarefa
              <ArrowDown aria-hidden="true" />
            </a>
          </Button>
        ) : null}
      </div>

      {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics without markers. */}
      <ol className="@container/tasks flex list-none flex-col gap-3" role="list">
        {ordered.map((action) => {
          const done = completed.has(action.id);
          const isNext = action === next;
          const titleId = `plan-task-${action.id}`;

          return (
            <li
              key={action.id}
              aria-current={isNext ? 'step' : undefined}
              className={cn(
                'grid min-w-0 items-start gap-4 rounded-2xl border border-border p-4 @min-[32rem]/tasks:grid-cols-[minmax(0,1fr)_auto] @min-[32rem]/tasks:items-center forced-colors:border-[CanvasText]',
                isNext && 'bg-muted',
              )}
            >
              <div className="flex min-w-0 flex-col gap-2">
                <p
                  className={cn(
                    'flex flex-wrap items-center gap-2 text-sm font-semibold',
                    done ? 'text-progress-text' : 'text-muted-foreground',
                  )}
                >
                  {done ? <Check aria-hidden="true" className="size-4 shrink-0" /> : null}
                  <span>
                    Dia {action.day} · {done ? 'Feita' : isNext ? 'Próxima tarefa' : 'Pendente'}
                  </span>
                </p>
                <h3
                  id={titleId}
                  tabIndex={isNext ? -1 : undefined}
                  className="scroll-mt-8 rounded-field text-headline font-semibold text-balance break-words focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {action.title}
                </h3>
                <p className="text-body text-pretty break-words text-muted-foreground">
                  {action.description}
                </p>
                {action.lessonId ? (
                  <Button asChild variant="link" size="inline" className="w-fit">
                    <Link href={`/sll/aula/${action.lessonId}`} aria-describedby={titleId}>
                      <Play aria-hidden="true" />
                      Ver a aula
                    </Link>
                  </Button>
                ) : null}
              </div>

              <form action={markAssistantTask} className="@min-[32rem]/tasks:max-w-56">
                <input type="hidden" name="planId" value={planId} />
                <input type="hidden" name="actionId" value={action.id} />
                <input type="hidden" name="completed" value={done ? 'false' : 'true'} />
                <Button variant={isNext ? 'default' : 'soft'} aria-describedby={titleId}>
                  {done ? 'Marcar como não feita' : 'Marcar como feita'}
                </Button>
              </form>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
