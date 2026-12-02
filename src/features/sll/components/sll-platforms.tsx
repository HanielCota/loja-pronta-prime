import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { sllCoursePlatformHref } from '../course-platform';

const upcomingPlatforms = [
  { slug: 'tiktok-shop', label: 'TikTok Shop', mark: 'bg-foreground' },
  { slug: 'mercado-livre', label: 'Mercado Livre', mark: 'bg-mercado-livre' },
] as const;

export function SllPlatforms({
  showUpcoming = true,
  courseNavigation,
}: {
  showUpcoming?: boolean;
  courseNavigation?: { platforms: string[]; current: string };
}) {
  return (
    <ul
      aria-label="Plataformas do SLL"
      className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-field bg-segment p-1"
    >
      <li>
        {courseNavigation?.platforms.length ? (
          <PlatformLink platform="shopee" current={courseNavigation.current}>
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-shopee" />
            Shopee
          </PlatformLink>
        ) : (
          <span className="flex items-center gap-2 rounded-lg bg-segment-thumb px-3 py-1.5 text-sm font-semibold text-foreground forced-colors:border forced-colors:border-[Highlight]">
            <span aria-hidden="true" className="size-2 rounded-full bg-shopee" />
            Shopee
          </span>
        )}
      </li>
      {upcomingPlatforms.map(({ slug, mark, label }) => {
        const courses = courseNavigation?.platforms.includes(slug) ? courseNavigation : null;

        if (!courses && !showUpcoming) {
          return null;
        }

        const dot = <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${mark}`} />;

        return (
          <li key={slug}>
            {courses ? (
              <PlatformLink platform={slug} current={courses.current}>
                {dot}
                {label}
              </PlatformLink>
            ) : (
              <span className="flex items-center gap-2 px-3 py-1.5 text-sm text-muted-foreground">
                {dot}
                {label} · em breve
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function PlatformLink({
  platform,
  current,
  children,
}: {
  platform: string;
  current: string;
  children: ReactNode;
}) {
  const isCurrent = platform === current;

  return (
    <Link
      href={sllCoursePlatformHref(platform)}
      aria-current={isCurrent ? 'page' : undefined}
      className={cn(
        'flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold hover:bg-segment-thumb hover:underline focus-visible:outline-2 focus-visible:outline-ring',
        isCurrent
          ? 'bg-segment-thumb text-foreground forced-colors:border forced-colors:border-[Highlight]'
          : 'text-link',
      )}
    >
      {children}
    </Link>
  );
}
