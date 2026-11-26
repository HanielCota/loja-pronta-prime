import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export function AdminDisclosureSummary({ children }: { children: ReactNode }) {
  return (
    <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-2xl py-2 text-body font-semibold wrap-anywhere text-link outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
      <span className="min-w-0">{children}</span>
      <ChevronDown
        aria-hidden="true"
        className="size-5 shrink-0 group-open/admin-disclosure:rotate-180 motion-safe:transition-transform motion-safe:duration-150"
      />
    </summary>
  );
}
