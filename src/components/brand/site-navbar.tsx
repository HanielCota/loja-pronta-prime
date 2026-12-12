import Image from 'next/image';
import { mascotStill } from './mascot/art';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import {
  MEMBER_AREA_COLUMN_GAP,
  MEMBER_AREA_GUTTERS,
  MEMBER_AREA_MAX_WIDTH,
  MEMBER_AREA_SIDEBAR_COLUMNS,
} from '@/lib/member-layout';

/** A marca (o mascote e o nome), que leva ao menu das áreas: na barra do topo e no menu do SLL. */
export function BrandLink({ className }: { className?: string }) {
  return (
    <Link
      href="/menu"
      prefetch={false}
      className={cn(
        '-ml-1 flex min-h-11 items-center gap-2 rounded-full py-1 pr-3 pl-1 text-body font-semibold whitespace-nowrap text-foreground outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid',
        className,
      )}
    >
      <Image src={mascotStill} alt="" width={32} height={32} className="size-8" />
      Escala Shop
    </Link>
  );
}

/** The header holds the brand and account controls. Member navigation belongs in the page rail. */
export function SiteNavbar({
  children,
  hasSidebar = false,
  sticky = false,
}: {
  children?: ReactNode;
  hasSidebar?: boolean;
  sticky?: boolean;
}) {
  return (
    <header
      data-sticky={sticky || undefined}
      className={cn(
        'border-b border-border bg-background',
        sticky &&
          'sm:sticky sm:top-0 sm:z-40 sm:bg-background/80 sm:backdrop-blur-xl sm:backdrop-saturate-150 opaque:sm:bg-background opaque:sm:backdrop-blur-none opaque:sm:backdrop-saturate-100',
      )}
    >
      <div
        className={cn(
          'mx-auto grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4',
          MEMBER_AREA_GUTTERS,
          hasSidebar
            ? [MEMBER_AREA_MAX_WIDTH, MEMBER_AREA_SIDEBAR_COLUMNS, MEMBER_AREA_COLUMN_GAP]
            : 'max-w-[1040px]',
        )}
      >
        <BrandLink className="max-w-full justify-self-start whitespace-normal" />
        {children ? (
          <div className="col-start-2 row-start-1 justify-self-end">{children}</div>
        ) : null}
      </div>
    </header>
  );
}
