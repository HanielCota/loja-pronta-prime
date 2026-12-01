import { MessagesSquare } from 'lucide-react';
import Link from 'next/link';
import { COMMUNITY_PATH, COMMUNITY_TITLE } from '@/features/community/model';
import { cn } from '@/lib/utils';

export type CommunityTab = 'link' | 'current';

export function CommunityNav({ current }: { current: boolean }) {
  return (
    <nav aria-label={COMMUNITY_TITLE} className="flex min-w-0">
      <Link
        href={COMMUNITY_PATH}
        prefetch={false}
        aria-current={current ? 'page' : undefined}
        className={cn(
          'relative flex min-h-11 items-center gap-2 text-sm font-semibold whitespace-nowrap outline-none after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] after:rounded-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid motion-safe:transition-colors motion-safe:duration-150 motion-safe:after:transition-colors sm:text-body forced-colors:after:[forced-color-adjust:none]',
          current
            ? 'text-foreground after:bg-primary forced-colors:after:bg-[Highlight]'
            : 'text-muted-foreground after:bg-transparent hover:text-foreground hover:after:bg-border',
        )}
      >
        <MessagesSquare
          aria-hidden="true"
          className={cn('hidden size-5 shrink-0 sm:block', current && 'text-link')}
        />
        {COMMUNITY_TITLE}
      </Link>
    </nav>
  );
}
