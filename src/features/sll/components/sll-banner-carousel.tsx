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
 * Destaques no topo do painel. Sem banner publicado, não mostra nada: um cartão grande dizendo
 * "nenhum aviso" empurrava o painel pra baixo sem dar nada pra ela fazer.
 */
export function SllBannerCarousel({ banners }: { banners: Banner[] }) {
  const [active, setActive] = useState(0);
  // Só anuncia a troca que ela pediu (nada ao abrir a página). A região fica sempre montada: a
  // parte do banner é recriada a cada troca, e região recriada junto com o texto não é anunciada.
  const [announcement, setAnnouncement] = useState('');
  if (!banners.length) {
    return null;
  }

  const banner = banners[active] ?? banners[0]!;
  const show = (index: number) => {
    setActive(index);
    setAnnouncement(`Banner ${index + 1} de ${banners.length}: ${banners[index]?.title ?? ''}`);
  };
  const next = (active + 1) % banners.length;
  const previous = (active - 1 + banners.length) % banners.length;
  // Claro, não roxo: no painel, o roxo é do próximo passo.
  const button = banner.destination.startsWith('/') ? (
    <Button asChild className="mt-2 max-w-full wrap-anywhere sm:w-auto" variant="soft">
      <Link href={banner.destination}>
        {banner.buttonLabel}
        <ArrowRight aria-hidden="true" />
      </Link>
    </Button>
  ) : (
    <Button asChild className="mt-2 max-w-full wrap-anywhere sm:w-auto" variant="soft">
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
      className={cn(panelCard, '@container gap-4 p-4 sm:p-5')}
    >
      <div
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
            fetchPriority="high"
            src={versionedSrc(`/api/sll/banner/${banner.id}`, banner.imageVersion)}
          />
        </div>
        <div className="relative flex min-w-0 flex-col items-start gap-3 px-1 @xl:col-start-1 @xl:row-start-1 @xl:m-4 @xl:w-1/2 @xl:self-center @xl:rounded-2xl @xl:bg-card @xl:p-5 forced-colors:@xl:border forced-colors:@xl:border-[CanvasText]">
          {banner.label ? (
            <p className="rounded-full bg-primary-soft px-3 py-1 text-sm font-medium wrap-anywhere text-link">
              {banner.label}
            </p>
          ) : null}
          {/* Fica antes do título da página: um parágrafo, não h2, pra não abrir a página com um
              subtítulo antes do h1. A seção já tem nome ("Destaques do SLL"). */}
          <p className="text-title font-semibold text-balance wrap-anywhere text-foreground @3xl:text-title-lg">
            {banner.title}
          </p>
          <p className="text-body text-pretty wrap-anywhere text-muted-foreground">
            {banner.description}
          </p>
          {button}
        </div>
      </div>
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
