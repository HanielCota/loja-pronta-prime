'use client';

import { useState } from 'react';
import { CheckIcon, ChevronLeft, ChevronRight, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LiveRegion } from '@/components/ui/live-region';
import { formatCentsBRL } from '@/lib/format-money';
import { cn } from '@/lib/utils';
import { STORE_TEMPLATE_PRODUCTS } from '../store-templates';
import { optionChecked, optionFocus } from './question/option-styles';
import { StickyAction } from './sticky-action';

export type PickerProduct = {
  id: string;
  title: string;
  imageUrl?: string | undefined;
  costCents: number;
  stock: number;
  hasVariations?: boolean | undefined;
};

const stockNumber = new Intl.NumberFormat('pt-BR');

/**
 * Os produtos de uma página da SellBridge. O cartão inteiro marca o produto; o contador mostra
 * quantos já estão no modelo (desta e das outras páginas) e trava os outros quando chega a cinco.
 * Mudar de página também salva, pra nada marcado se perder. Sem JavaScript, as caixas funcionam e
 * o servidor recusa mais de cinco.
 */
export function TemplateProductPicker({
  products,
  initialChecked,
  keptElsewhere,
  previousPage,
  nextPage,
  page,
  totalPages,
}: {
  products: readonly PickerProduct[];
  initialChecked: readonly string[];
  /** Quantos produtos já escolhidos estão em outras páginas. */
  keptElsewhere: number;
  previousPage: number | null;
  nextPage: number | null;
  page: number;
  totalPages: number;
}) {
  const [checked, setChecked] = useState<string[]>([...initialChecked]);
  const total = keptElsewhere + checked.length;
  const full = total >= STORE_TEMPLATE_PRODUCTS;
  const counter = `${total} de ${STORE_TEMPLATE_PRODUCTS} escolhidos`;

  return (
    <>
      {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles -- Safari tira a semântica de lista em grade. */}
      <ul role="list" className="grid gap-3 sm:grid-cols-2">
        {products.map((product, index) => {
          const isChecked = checked.includes(product.id);
          return (
            <li key={product.id} className="min-w-0">
              <label
                className={cn(
                  'group/opt flex h-full min-h-24 cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] border-input bg-card p-3 text-body transition-[background-color,border-color,transform] duration-100 active:scale-[0.98] motion-reduce:active:scale-100',
                  'has-disabled:cursor-not-allowed has-disabled:opacity-50',
                  optionFocus,
                  optionChecked,
                )}
              >
                <input
                  type="checkbox"
                  name="product"
                  value={product.id}
                  checked={isChecked}
                  disabled={!isChecked && full}
                  onChange={(event) =>
                    setChecked((current) =>
                      event.target.checked
                        ? [...current, product.id]
                        : current.filter((id) => id !== product.id),
                    )
                  }
                  className="sr-only"
                />
                {product.imageUrl ? (
                  // oxlint-disable-next-line nextjs/no-img-element -- foto externa da SellBridge, sem otimização do Next.
                  <img
                    alt=""
                    className="size-20 shrink-0 rounded-xl bg-muted object-contain"
                    decoding="async"
                    height={80}
                    loading={index < 4 ? 'eager' : 'lazy'}
                    referrerPolicy="no-referrer"
                    src={product.imageUrl}
                    width={80}
                  />
                ) : (
                  <span aria-hidden="true" className="size-20 shrink-0 rounded-xl bg-muted" />
                )}
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="font-semibold wrap-anywhere">{product.title}</span>
                  <span className="text-muted-foreground group-has-checked/opt:text-foreground/80">
                    Custo {product.hasVariations ? 'a partir de ' : ''}
                    {formatCentsBRL(product.costCents)}
                  </span>
                  <span className="text-muted-foreground group-has-checked/opt:text-foreground/80">
                    {product.stock > 0
                      ? `Estoque ${stockNumber.format(product.stock)}`
                      : 'Sem estoque'}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="grid size-6 shrink-0 place-items-center self-start rounded-full border-[1.5px] border-muted-foreground text-primary-foreground group-has-checked/opt:border-primary group-has-checked/opt:bg-primary"
                >
                  <CheckIcon className="hidden size-4 group-has-checked/opt:block" />
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <StickyAction className="z-10 flex flex-col gap-3 sm:sticky sm:flex-row sm:flex-wrap sm:items-center sm:bg-background/90 sm:py-3 sm:backdrop-blur-md">
        <p className="text-body font-semibold tabular-nums" aria-hidden="true">
          {counter}
          {full ? (
            <span className="font-normal text-muted-foreground">
              {keptElsewhere && !checked.length
                ? ' · para trocar, desmarque um na página dele'
                : ' · limite atingido'}
            </span>
          ) : null}
        </p>
        <LiveRegion>{counter}</LiveRegion>
        <Button type="submit" className="sm:w-fit">
          <Save aria-hidden="true" />
          Salvar produtos
        </Button>
        {previousPage || nextPage ? (
          <div className="flex items-center gap-2 sm:ms-auto">
            <span className="text-body text-muted-foreground">
              Página {page} de {Math.max(1, totalPages)}
            </span>
            {previousPage ? (
              <Button
                type="submit"
                name="ir"
                value={previousPage}
                variant="soft"
                className="w-auto px-4"
                aria-label="Salvar e ir para a página anterior"
              >
                <ChevronLeft aria-hidden="true" className="rtl:rotate-180" />
                Anterior
              </Button>
            ) : null}
            {nextPage ? (
              <Button
                type="submit"
                name="ir"
                value={nextPage}
                variant="soft"
                className="w-auto px-4"
                aria-label="Salvar e ir para a próxima página"
              >
                Próxima
                <ChevronRight aria-hidden="true" className="rtl:rotate-180" />
              </Button>
            ) : null}
          </div>
        ) : null}
      </StickyAction>
    </>
  );
}
