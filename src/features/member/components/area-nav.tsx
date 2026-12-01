import { GraduationCapIcon, MessagesSquare, StoreIcon } from 'lucide-react';
import Link from 'next/link';
import type { ProductId } from '@/config/products';
import { COMMUNITY_PATH, COMMUNITY_TITLE } from '@/features/community/model';
import { PRODUCTS } from '@/features/products/catalog';
import { cn } from '@/lib/utils';

export type CommunityTab = 'link' | 'current';

export function AreaSwitcher({
  current,
  courseArea = { href: PRODUCTS.sll.path, label: PRODUCTS.sll.name },
}: {
  current: ProductId;
  courseArea?: { href: string; label: string } | undefined;
}) {
  const store = PRODUCTS['loja-pronta'];
  const destinations = [
    { id: 'loja-pronta', href: store.path, label: store.name, Icon: StoreIcon },
    { id: 'sll', ...courseArea, Icon: GraduationCapIcon },
  ];

  return (
    <nav aria-label="Suas áreas" className="min-w-0 self-start">
      <ul className="inline-flex max-w-full flex-wrap gap-1 rounded-full bg-segment p-1 forced-colors:outline forced-colors:outline-[CanvasText]">
        {destinations.map(({ id, href, label, Icon }) => (
          <li key={id} className="max-w-full min-w-0">
            <Link
              href={href}
              aria-current={id === current ? 'true' : undefined}
              className="flex min-h-11 items-center gap-2 rounded-full border border-transparent px-4 text-body font-semibold wrap-anywhere text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid aria-[current=true]:bg-segment-thumb aria-[current=true]:text-foreground aria-[current=true]:shadow-sm forced-colors:aria-[current=true]:border-[Highlight]"
            >
              <Icon aria-hidden="true" className="size-5 shrink-0" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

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
