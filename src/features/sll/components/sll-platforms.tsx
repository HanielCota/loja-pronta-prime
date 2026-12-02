const upcomingPlatforms = [
  { label: 'TikTok Shop', mark: 'bg-foreground' },
  { label: 'Mercado Livre', mark: 'bg-mercado-livre' },
] as const;

export function SllPlatforms({ showUpcoming = true }: { showUpcoming?: boolean }) {
  return (
    <ul
      aria-label="Plataformas do SLL"
      className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-field bg-segment p-1"
    >
      <li className="flex items-center gap-2 rounded-lg bg-segment-thumb px-3 py-1.5 text-sm font-semibold text-foreground forced-colors:border forced-colors:border-[Highlight]">
        <span aria-hidden="true" className="size-2 rounded-full bg-shopee" />
        Shopee
      </li>
      {showUpcoming
        ? upcomingPlatforms.map(({ mark, label }) => (
            <li
              key={label}
              className="flex items-center gap-2 px-3 py-1.5 text-sm text-muted-foreground"
            >
              <span aria-hidden="true" className={`size-2 rounded-full ${mark}`} />
              <span>{label} · em breve</span>
            </li>
          ))
        : null}
    </ul>
  );
}
