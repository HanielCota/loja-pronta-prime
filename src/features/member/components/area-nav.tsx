import { GraduationCapIcon, MessagesSquare, StoreIcon, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { PRODUCT_IDS, type ProductId } from '@/config/products';
import { COMMUNITY_PATH, COMMUNITY_TITLE } from '@/features/community/model';
import { PRODUCTS } from '@/features/products/catalog';
import { cn } from '@/lib/utils';

/** O desenho de cada área (o nome vem do catálogo). */
const ICONS: Record<ProductId, LucideIcon> = { 'loja-pronta': StoreIcon, sll: GraduationCapIcon };

/** A Loja Pronta primeiro, como na escolha de área. */
const ORDER: ProductId[] = ['loja-pronta', ...PRODUCT_IDS.filter((id) => id !== 'loja-pronta')];

export type CommunityTab = 'link' | 'current';

/**
 * Pra quem tem os dois produtos: as áreas como abas na barra do topo, do jeito tradicional de um
 * site. O nome da aba diz o que tem lá ("Minha loja", "Curso SLL"), pra não repetir a marca ao
 * lado. A da vez tem o ícone azul e um traço azul de 3px por cima da linha da barra. Um toque
 * troca de área, sem passar pela escolha do início. São links de verdade (funcionam sem
 * JavaScript); o leitor de tela ouve "página atual" na da vez.
 */
export function AreaNav({
  current,
  courseArea,
  communityTab,
}: {
  current?: ProductId | undefined;
  courseArea?: { href: string; label: string } | undefined;
  communityTab?: CommunityTab | undefined;
}) {
  const destinations = current
    ? ORDER.map((id) => ({
        href: id === 'sll' && courseArea ? courseArea.href : PRODUCTS[id].path,
        label: id === 'sll' && courseArea ? courseArea.label : PRODUCTS[id].tab,
        Icon: ICONS[id],
        active: id === current,
      }))
    : [];

  if (communityTab) {
    destinations.push({
      href: COMMUNITY_PATH,
      label: COMMUNITY_TITLE,
      Icon: MessagesSquare,
      active: communityTab === 'current',
    });
  }

  return (
    <nav aria-label="Suas áreas" className="flex min-w-0">
      <ul className={cn('flex gap-6', communityTab && 'flex-wrap gap-x-4 gap-y-0 sm:gap-x-6')}>
        {destinations.map(({ href, label, Icon, active }) => (
          <li key={href} className="flex">
            <Link
              href={href}
              prefetch={href === COMMUNITY_PATH ? false : null}
              aria-current={active ? 'page' : undefined}
              className={cn(
                // O traço é um ::after colado no pé da barra (-bottom-px: por cima da linha de
                // 1px). No alto contraste, ele usa a cor de destaque do sistema.
                'relative flex min-h-11 items-center gap-2 text-body font-semibold whitespace-nowrap outline-none after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] after:rounded-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid motion-safe:transition-colors motion-safe:duration-150 motion-safe:after:transition-colors forced-colors:after:[forced-color-adjust:none]',
                communityTab && 'text-sm sm:text-body',
                active
                  ? 'text-foreground after:bg-primary forced-colors:after:bg-[Highlight]'
                  : 'text-muted-foreground after:bg-transparent hover:text-foreground hover:after:bg-border',
              )}
            >
              <Icon
                aria-hidden="true"
                className={cn(
                  'size-5 shrink-0',
                  communityTab && 'hidden sm:block',
                  active && 'text-link',
                )}
              />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
