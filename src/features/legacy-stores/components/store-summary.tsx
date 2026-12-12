import { ChevronDownIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function StoreSummary({ children }: { children: ReactNode }) {
  return (
    <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-2xl py-2 text-body font-semibold wrap-anywhere text-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid">
      <span>{children}</span>
      <ChevronDownIcon
        aria-hidden="true"
        className="size-5 shrink-0 group-open/store:rotate-180 motion-safe:transition-transform motion-safe:duration-150"
      />
    </summary>
  );
}
