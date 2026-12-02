import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { zeLessonHref, zeLessonVideo } from '../course';

type Lesson = { id: string; title: string; blocks: Array<{ kind: string; data: unknown }> };

export function ZeLessonList({
  lessons,
  completed,
  currentId,
  fromCatalog = false,
}: {
  lessons: Lesson[];
  completed: Set<string>;
  currentId?: string;
  fromCatalog?: boolean;
}) {
  return (
    <ol
      className={cn(
        'flex flex-col',
        currentId === undefined && 'divide-y divide-border border-t border-border',
        currentId !== undefined && 'relative min-h-0 gap-1 p-1 @[40rem]:overflow-y-auto',
      )}
    >
      {lessons.map((lesson, index) => {
        const available = Boolean(zeLessonVideo(lesson.blocks));
        const isCurrent = currentId === lesson.id;
        const content = (
          <>
            <span
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-full border border-border text-sm text-muted-foreground',
                isCurrent && 'border-primary bg-primary text-primary-foreground',
              )}
            >
              <span className="sr-only">Aula </span>
              {index + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{lesson.title}</span>
              {!available ? <span className="text-sm text-muted-foreground">Em breve</span> : null}
            </span>
            {available ? (
              completed.has(lesson.id) ? (
                <Check aria-label="Concluída" className="size-5 shrink-0 text-progress-text" />
              ) : (
                <ArrowRight aria-hidden="true" className="size-5 shrink-0 text-link" />
              )
            ) : null}
          </>
        );
        const className = cn(
          'flex items-center gap-3 px-2',
          currentId === undefined && 'min-h-14 rounded-2xl py-3 text-body',
          currentId !== undefined && 'min-h-12 rounded-xl py-2 text-sm wrap-anywhere',
        );
        return (
          <li key={lesson.id}>
            {available ? (
              <Link
                href={zeLessonHref(lesson.id, { fromCatalog })}
                aria-current={isCurrent ? 'step' : undefined}
                className={cn(
                  className,
                  'text-foreground outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-colors',
                  isCurrent &&
                    'relative bg-primary-soft text-link before:absolute before:inset-y-2 before:start-0 before:w-0.5 before:rounded-full before:bg-link forced-colors:before:bg-[Highlight]',
                )}
              >
                {content}
              </Link>
            ) : (
              <div className={`${className} text-muted-foreground`}>{content}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
