import { ArrowRightIcon, BookOpenIcon, ChevronLeftIcon, StoreIcon } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { mascotStill } from '@/components/brand/mascot/art';
import { Button } from '@/components/ui/button';
import type { ProductId } from '@/config/products';
import { cn } from '@/lib/utils';
import { PRODUCTS } from '../catalog';
import type { ProductStatus } from '../chooser';

/** Ordem na escolha: a Loja Pronta vem primeiro (a fase 1 dela depende da aluna). */
const ORDER: ProductId[] = ['loja-pronta', 'sll'];

type ProductChooserProps = {
  products: ProductId[];
  /**
   * Última área aberta: o bloco dela diz "Continuar" em vez de "Entrar" (a não ser que o
   * andamento traga o próprio texto do botão).
   */
  lastArea?: ProductId | undefined;
  /** Andamento de cada produto (quando há), mostrado no bloco dele. */
  status?: Partial<Record<ProductId, ProductStatus>> | undefined;
  /** The area with an available next step gets the filled action. */
  primary?: ProductId | undefined;
  course?: Pick<(typeof PRODUCTS)['sll'], 'title' | 'pitch' | 'path'> | undefined;
};

/** The store shows its current task first. The course uses a compact row with a direct link. */
export function ProductChooser({
  products,
  lastArea,
  status,
  primary,
  course,
}: ProductChooserProps) {
  const ordered = ORDER.filter((product) => products.includes(product));
  const main = primary ?? (products.includes('sll') ? 'sll' : ordered[0]);

  return (
    <ul className="@container grid gap-4">
      {ordered.map((product) => {
        const { title, pitch, path } = product === 'sll' && course ? course : PRODUCTS[product];
        const current = status?.[product];
        const isStore = product === 'loja-pronta';
        const isMain = product === main;
        const Icon = isStore ? StoreIcon : BookOpenIcon;
        const verb = current?.cta ?? (product === lastArea ? 'Continuar' : 'Entrar');
        const id = `produto-${product}`;
        const caption = isStore
          ? current?.caption
          : [course?.title ?? 'SLL', current?.caption].filter(Boolean).join(' · ');
        const detail = current?.detail ?? (current ? undefined : pitch);
        const icon = (
          <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-link forced-colors:border forced-colors:border-[CanvasText]">
            <Icon aria-hidden="true" className="size-5" />
          </span>
        );
        const summary = (
          <div id={`${id}-andamento`} className="flex min-w-0 flex-col gap-1">
            {isMain ? <span className="sr-only">Recomendado agora.</span> : null}
            {caption ? <p className="text-sm text-muted-foreground">{caption}</p> : null}
            <h2
              className={cn(
                'font-semibold text-balance wrap-anywhere',
                isStore ? 'text-title @xl:text-title-lg' : 'text-headline',
              )}
            >
              {current?.label ?? title}
            </h2>
            {detail ? (
              <p className="text-body text-pretty text-muted-foreground">{detail}</p>
            ) : null}
          </div>
        );
        const action = (
          <Button
            asChild
            variant={isMain ? 'default' : 'soft'}
            className={cn(
              'px-4 motion-reduce:transition-none @xl:w-fit forced-colors:border-[LinkText]',
              isStore ? 'mt-1' : 'col-start-2 @xl:col-start-auto',
              isMain ? 'group-hover/product:bg-primary-hover' : 'group-hover/product:bg-primary/15',
            )}
          >
            <span aria-hidden="true">
              {verb}
              <ArrowRightIcon className="size-5 rtl:rotate-180" />
            </span>
          </Button>
        );

        return (
          <li
            key={product}
            className={cn(
              'min-w-0 rounded-card border border-transparent bg-card p-5 shadow-card @xl:px-7 forced-colors:border-[CanvasText]',
              isStore && '@xl:py-7',
            )}
          >
            <Link
              href={current?.href ?? path}
              prefetch={false}
              aria-label={`${verb}, ${title}`}
              aria-describedby={`${id}-andamento`}
              className={cn(
                'group/product min-w-0 rounded-2xl text-start outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring focus-visible:outline-solid',
                isStore
                  ? 'flex items-center gap-6'
                  : 'grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)_auto] @xl:gap-x-4',
              )}
            >
              {isStore ? (
                <>
                  <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
                    <p className="flex items-center gap-3 text-body font-semibold">
                      {icon}
                      {title}
                    </p>
                    {summary}
                    {action}
                  </div>
                  <Image
                    src={mascotStill}
                    alt=""
                    width={160}
                    height={160}
                    className="hidden size-40 shrink-0 @xl:block"
                  />
                </>
              ) : (
                <>
                  {icon}
                  {summary}
                  {action}
                </>
              )}
            </Link>
            {current?.secondaryAction ? (
              <Link
                href={current.secondaryAction.href}
                prefetch={false}
                className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-full font-semibold text-link underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid"
              >
                <ChevronLeftIcon aria-hidden="true" className="size-5 shrink-0 rtl:rotate-180" />
                {current.secondaryAction.label}
              </Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
