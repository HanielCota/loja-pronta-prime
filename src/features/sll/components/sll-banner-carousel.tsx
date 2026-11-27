'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LiveRegion } from '@/components/ui/live-region';
import { panelCard } from '@/features/member/components/area-shell';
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
export function SllBannerCarousel({
  banners,
  studyAction,
}: {
  banners: Banner[];
  studyAction?: { href: string; label: string } | null;
}) {
  const [selected, setSelected] = useState(0);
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
  // Claro, não roxo: no painel, o roxo é do próximo passo.
  const button = banner.destination.startsWith('/') ? (
    <Button asChild className="max-w-full wrap-anywhere sm:w-auto" variant="soft">
      <Link href={banner.destination}>
        {banner.buttonLabel}
        <ArrowRight aria-hidden="true" />
      </Link>
    </Button>
  ) : (
    <Button asChild className="max-w-full wrap-anywhere sm:w-auto" variant="soft">
      <a href={banner.destination} rel="noopener noreferrer" target="_blank">
        {banner.buttonLabel}
        <ArrowRight aria-hidden="true" />
        <span className="sr-only"> (abre em outra aba)</span>
      </a>
    </Button>
  );

  return (
    <section
      aria-labelledby="sll-dashboard-highlights"
      aria-roledescription="carrossel"
      className={cn(panelCard, '@container gap-4 p-5 sm:p-6')}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p id="sll-dashboard-highlights" className="text-headline font-semibold text-foreground">
          Destaques do SLL
        </p>
        {studyAction ? (
          <Button
            asChild
            variant="link"
            size="inline"
            className="text-sm whitespace-normal sm:hidden"
          >
            <Link href={studyAction.href}>
              {studyAction.label}
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ) : null}
      </div>
      <figure
        aria-roledescription="banner"
        aria-label={`${active + 1} de ${banners.length}`}
        className="grid gap-4 motion-safe:animate-in motion-safe:duration-300 motion-safe:fade-in"
        key={banner.id}
      >
        <div className="relative aspect-video @xl:col-start-1 @xl:row-start-1 @xl:aspect-auto @xl:min-h-64">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt={banner.imageAlt ?? ''}
            className="absolute inset-0 size-full rounded-2xl object-cover @xl:object-right"
            width={1280}
            height={720}
            fetchPriority={active === 0 ? 'high' : undefined}
            src={versionedSrc(`/api/sll/banner/${banner.id}`, banner.imageVersion)}
          />
        </div>
        <figcaption className="relative flex min-w-0 flex-col items-start gap-4 @xl:col-start-1 @xl:row-start-1 @xl:m-4 @xl:w-1/2 @xl:self-center @xl:rounded-2xl @xl:bg-card @xl:p-5 sm:@xl:p-6 forced-colors:@xl:border forced-colors:@xl:border-[CanvasText]">
          {banner.label ? (
            <p className="rounded-full bg-primary-soft px-3 py-1 text-sm font-medium wrap-anywhere text-link">
              {banner.label}
            </p>
          ) : null}
          <p className="text-title font-semibold text-balance wrap-anywhere text-foreground @3xl:text-title-lg">
            {banner.title}
          </p>
          <p className="text-body text-pretty wrap-anywhere text-muted-foreground">
            {banner.description}
          </p>
          {button}
        </figcaption>
      </figure>
      {banners.length > 1 ? (
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button
            aria-label="Banner anterior"
            onClick={() => show(previous)}
            size="icon"
            type="button"
            variant="soft"
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
          <fieldset className="flex flex-wrap items-center justify-center gap-1">
            <legend className="sr-only">Escolher banner</legend>
            {banners.map((item, index) => (
              <button
                aria-pressed={index === active}
                aria-label={`Mostrar banner ${index + 1}: ${item.title}`}
                className={cn(
                  'flex min-h-11 min-w-11 items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring forced-colors:border forced-colors:border-[ButtonText]',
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
                      ? 'w-6 bg-primary forced-colors:bg-[Highlight]'
                      : 'w-2 bg-muted-foreground forced-colors:bg-[ButtonText]',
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
          >
            <ArrowRight aria-hidden="true" />
          </Button>
        </div>
      ) : null}
      <LiveRegion>{announcement}</LiveRegion>
    </section>
  );
}
