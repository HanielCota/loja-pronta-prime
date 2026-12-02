import type { ReactNode } from 'react';

export function SllLessonHeading({
  title,
  label,
  children,
}: {
  title: string;
  label?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      {label && <p className="text-sm font-semibold tracking-wide text-link uppercase">{label}</p>}
      <h2
        id="lesson-title"
        tabIndex={-1}
        className="text-title font-bold text-balance wrap-anywhere text-foreground outline-none sm:text-title-lg"
      >
        {title}
      </h2>
      {children}
    </div>
  );
}
