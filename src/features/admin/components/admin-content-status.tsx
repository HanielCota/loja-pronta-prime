import type { ReactNode } from 'react';
import { CircleCheck, FilePenLine, Pencil } from 'lucide-react';

const statusIcons = {
  published: CircleCheck,
  draft: FilePenLine,
  unsaved: Pencil,
} as const;

export function AdminContentStatus({
  state,
  children,
}: {
  state: keyof typeof statusIcons;
  children: ReactNode;
}) {
  const Icon = statusIcons[state];

  return (
    <span className="inline-flex max-w-full min-w-0 items-start gap-1.5 align-top text-sm font-normal text-muted-foreground">
      <Icon
        aria-hidden="true"
        className="mt-[0.25em] size-[1em] shrink-0"
        size={16}
        absoluteStrokeWidth
      />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </span>
  );
}
