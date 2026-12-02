'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LiveRegion } from '@/components/ui/live-region';
import { panelCard } from '@/features/member/components/area-shell';
import { useHydrated } from '@/hooks/use-hydrated';
import { versionedSrc } from '@/lib/storage-version';
import { cn } from '@/lib/utils';

type Banner = {
  id: string;
  label: string | null;
  title: string;
  description: string;
  buttonLabel: string;
  destination: string;
  imageAlt: string | null;
  imageVersion: string | null;
};

/**
 * Published dashboard highlights. An empty list leaves space for the study and store actions.
 */
export function SllBannerCarousel({ banners }: { banners: Banner[] }) {
  const [selected, setSelected] = useState(0);
  const canNavigate = useHydrated() && banners.length > 1;
  // Só anuncia a troca que ela pediu (nada ao abrir a página). A região fica sempre montada: a
  // parte do banner é recriada a cada troca, e região recriada junto com o texto não é anunciada.
  const [announcement, setAnnouncement] = useState('');
  if (!banners.length) {
    return null;
  }

  const active = selected < banners.length ? selected : 0;
  const banner = banners[active]!;
  const show = (index: number) => {
    setSelected(index);
    setAnnouncement(`Banner ${index + 1} de ${banners.length}: ${banners[index]?.title ?? ''}`);
  };
  const next = (active + 1) % banners.length;
  const previous = (active - 1 + banners.length) % banners.length;
  const actionClass =
    'w-fit max-w-full px-5 wrap-anywhere @[40rem]:bg-banner-ink @[40rem]:text-banner-shade @[40rem]:hover:bg-banner-ink/90 @[40rem]:focus-visible:outline-banner-ink';
  const button = banner.destination.startsWith('/') ? (
    <Button asChild className={actionClass}>
      <Link href={banner.destination}>
        {banner.buttonLabel}
        <ArrowRight aria-hidden="true" />
      </Link>
    </Button>
  ) : (
    <Button asChild className={actionClass}>
      <a href={banner.destination} rel="noopener noreferrer" target="_blank">
        {banner.buttonLabel}
        <ArrowRight aria-hidden="true" />
        <span className="sr-only"> (abre em outra aba)</span>
      </a>
    </Button>
  );

  return (
    <section
      aria-label="Destaques do SLL"
      aria-roledescription="carrossel"
      className="@container relative rounded-card"
    >
      <figure
        aria-roledescription="banner"
        aria-label={`${active + 1} de ${banners.length}`}
        className={cn(
          panelCard,
          'relative isolate grid gap-0 overflow-hidden p-0 sm:p-0 @[40rem]:bg-banner-shade',
        )}
        key={banner.id}
      >
        <div className="relative aspect-video @[40rem]:absolute @[40rem]:inset-0 @[40rem]:aspect-auto">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt={banner.imageAlt ?? ''}
            className="absolute inset-0 size-full object-cover @[40rem]:object-right"
            width={1280}
            height={720}
            fetchPriority={active === 0 ? 'high' : undefined}
            src={versionedSrc(`/api/sll/banner/${banner.id}`, banner.imageVersion)}
          />
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden bg-linear-to-r from-banner-shade/95 via-banner-shade/90 via-45% to-transparent to-68% @[40rem]:block"
        />
        <figcaption
          className={cn(
            'relative z-10 flex min-w-0 flex-col items-start justify-center gap-4 px-5 py-6 @[40rem]:min-h-80 @[40rem]:max-w-[54%] @[40rem]:px-14 @[40rem]:text-banner-ink @5xl:min-h-88',
            canNavigate && '@[40rem]:pb-14',
          )}
        >
          {banner.label ? (
            <p className="rounded-full bg-primary-soft px-3 py-1 text-sm font-semibold wrap-anywhere text-link uppercase @[40rem]:bg-banner-ink/20 @[40rem]:text-banner-ink">
              {banner.label}
            </p>
          ) : null}
          <p className="text-title font-bold text-pretty wrap-anywhere @4xl:text-title-xl">
            {banner.title}
          </p>
          <p className="text-body text-pretty wrap-anywhere text-muted-foreground @[40rem]:text-banner-ink">
            {banner.description}
          </p>
          {button}
        </figcaption>
      </figure>
      {canNavigate ? (
        <div className="flex flex-wrap items-center justify-center gap-1 @[40rem]:pointer-events-none @[40rem]:absolute @[40rem]:inset-0 @[40rem]:z-10 @[40rem]:items-end @[40rem]:gap-0 @[40rem]:pb-1">
          <Button
            aria-label="Banner anterior"
            onClick={() => show(previous)}
            size="icon"
            type="button"
            variant="soft"
            className="rounded-full @[40rem]:pointer-events-auto @[40rem]:absolute @[40rem]:top-1/2 @[40rem]:left-2 @[40rem]:-translate-y-1/2 @[40rem]:bg-banner-shade/90 @[40rem]:text-banner-ink @[40rem]:hover:bg-banner-shade @[40rem]:focus-visible:outline-banner-ink"
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <fieldset className="flex flex-wrap items-center justify-center gap-1 @[40rem]:pointer-events-auto @[40rem]:rounded-full @[40rem]:bg-banner-shade/80">
            <legend className="sr-only">Escolher banner</legend>
            {banners.map((item, index) => (
              <button
                aria-pressed={index === active}
                aria-label={`Mostrar banner ${index + 1}: ${item.title}`}
                className={cn(
                  'flex min-h-11 min-w-11 items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring @[40rem]:hover:bg-banner-shade @[40rem]:focus-visible:outline-banner-ink forced-colors:border forced-colors:border-[ButtonText]',
                )}
                key={item.id}
                onClick={() => show(index)}
                type="button"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-2 rounded-full motion-safe:transition-[width]',
                    index === active
                      ? 'w-6 bg-primary @[40rem]:bg-banner-ink forced-colors:bg-[Highlight]'
                      : 'w-2 bg-muted-foreground @[40rem]:bg-banner-ink/65 forced-colors:bg-[ButtonText]',
                  )}
                />
              </button>
            ))}
          </fieldset>
          <Button
            aria-label="Próximo banner"
            onClick={() => show(next)}
            size="icon"
            type="button"
            variant="soft"
            className="rounded-full @[40rem]:pointer-events-auto @[40rem]:absolute @[40rem]:top-1/2 @[40rem]:right-2 @[40rem]:-translate-y-1/2 @[40rem]:bg-banner-shade/90 @[40rem]:text-banner-ink @[40rem]:hover:bg-banner-shade @[40rem]:focus-visible:outline-banner-ink"
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      ) : null}
      <LiveRegion>{announcement}</LiveRegion>
    </section>
  );
}
