import { SllBrandLogo } from './sll-brand-logo';

const upcomingPlatforms = [
  { brand: 'tiktok-shop', label: 'TikTok Shop' },
  { brand: 'mercado-livre', label: 'Mercado Livre' },
] as const;

export function SllPlatforms() {
  return (
    <div className="border-b border-border pb-4 forced-colors:border-[CanvasText]">
      <ul
        aria-label="Plataformas do SLL"
        className="flex w-fit max-w-full flex-wrap items-center gap-2 rounded-2xl bg-segment p-2"
      >
        <li className="flex items-center gap-2 rounded-full bg-card px-3 py-1 text-sm font-semibold text-link forced-colors:border forced-colors:border-[Highlight]">
          <SllBrandLogo brand="shopee" className="size-5" />
          Shopee
        </li>
        {upcomingPlatforms.map(({ brand, label }) => (
          <li
            key={brand}
            className="flex items-center gap-2 px-3 py-1 text-sm text-muted-foreground"
          >
            <SllBrandLogo brand={brand} className="size-5" />
            <span>{label} · em breve</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
