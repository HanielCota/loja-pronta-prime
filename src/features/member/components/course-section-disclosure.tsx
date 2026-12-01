import type { ReactNode } from 'react';
import { BookOpen, ChevronDown } from 'lucide-react';

export function CourseSectionDisclosure({
  label,
  current,
  children,
}: {
  label: string;
  current?: string | undefined;
  children: ReactNode;
}) {
  return (
    <details
      data-instant-disclosure
      className="group rounded-card bg-card p-4 shadow-card forced-colors:border forced-colors:border-[CanvasText]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-2.5 py-1 text-body font-semibold text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
        <BookOpen aria-hidden="true" className="size-5 shrink-0 text-link" />
        <span className="flex min-w-0 flex-1 flex-col wrap-anywhere">
          <span>{label}</span>
          {current ? (
            <span className="text-sm font-normal text-muted-foreground">{current}</span>
          ) : null}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-5 shrink-0 group-open:rotate-180 motion-safe:transition-transform"
        />
      </summary>
      <div className="mt-2 max-h-[60svh] overflow-y-auto overscroll-y-contain border-t border-border pt-3 forced-colors:border-[CanvasText]">
        {children}
      </div>
    </details>
  );
}
