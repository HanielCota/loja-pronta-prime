import Link from 'next/link';

const upcomingPlatforms = [
  { slug: 'tiktok-shop', label: 'TikTok Shop', mark: 'bg-foreground' },
  { slug: 'mercado-livre', label: 'Mercado Livre', mark: 'bg-mercado-livre' },
] as const;

export function SllPlatforms({
  showUpcoming = true,
  courseLinks,
}: {
  showUpcoming?: boolean;
  courseLinks?: ReadonlyMap<string, string>;
}) {
  return (
    <ul
      aria-label="Plataformas do SLL"
      className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-field bg-segment p-1"
    >
      <li className="flex items-center gap-2 rounded-lg bg-segment-thumb px-3 py-1.5 text-sm font-semibold text-foreground forced-colors:border forced-colors:border-[Highlight]">
        <span aria-hidden="true" className="size-2 rounded-full bg-shopee" />
        Shopee
      </li>
      {upcomingPlatforms.map(({ slug, mark, label }) => {
        const href = courseLinks?.get(slug);

        if (!href && !showUpcoming) {
          return null;
        }

        const dot = <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${mark}`} />;

        return (
          <li key={slug}>
            {href ? (
              <Link
                href={href}
                className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-link hover:bg-segment-thumb hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                {dot}
                {label}
              </Link>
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
