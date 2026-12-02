import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronRightIcon, PackageSearchIcon } from 'lucide-react';
import { panelCard } from '@/features/member/components/area-shell';
import { cn } from '@/lib/utils';
import { LOJA_PRONTA_SUPPLIERS_PATH } from '../catalog-links';

/**
 * O que ajuda a loja fora do caminho principal (fornecedores, SellBridge), num cartão com título,
 * no fim do painel. Antes era um link solto embaixo do caminho, sem dizer pra que servia.
 */
export function LojaProntaStoreTools({ children }: { children?: ReactNode }) {
  return (
    <section aria-labelledby="mais-para-sua-loja" className={cn(panelCard, 'gap-4')}>
      <h2
        id="mais-para-sua-loja"
        className="text-sm font-semibold tracking-wide text-muted-foreground uppercase"
      >
        Mais para sua loja
      </h2>
      <Link
        href={LOJA_PRONTA_SUPPLIERS_PATH}
        prefetch={false}
        className="group -mx-3 flex min-h-11 items-center gap-4 rounded-2xl px-3 py-2 outline-ring hover:bg-muted focus-visible:outline-2 motion-safe:transition-colors"
      >
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-link">
          <PackageSearchIcon aria-hidden="true" className="size-5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-body font-semibold">Fornecedores</span>
          <span className="text-sm text-pretty text-muted-foreground">
            Veja onde comprar os produtos para vender.
          </span>
        </span>
        <ChevronRightIcon
          aria-hidden="true"
          className="size-5 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
        />
      </Link>
      {children}
    </section>
  );
}
