'use client';

import { useState, type ReactNode } from 'react';
import { CheckIcon, ChevronDown, ChevronLeft, ChevronRight, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LiveRegion } from '@/components/ui/live-region';
import { formatCentsBRL } from '@/lib/format-money';
import { cn } from '@/lib/utils';
import { STORE_TEMPLATE_PRODUCTS } from '../store-templates';
import {
  groupPickerProducts,
  variantLabel,
  type ProductGroup,
  type ProductVariant,
} from '../template-product-groups';
import { Chip } from './question/option-field';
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

const cardBase =
  'group/opt flex h-full min-h-24 items-center gap-3 rounded-2xl border-[1.5px] border-input bg-card p-3 text-body';

/**
 * Os produtos de uma página da SellBridge. Variações cadastradas como produtos separados (uma
 * cor, um tamanho) viram um cartão só: tocar abre as cores e os tamanhos pra marcar. Cada
 * variação marcada é um produto do modelo. O contador soma desta e das outras páginas e trava o
 * resto quando chega ao limite. Mudar de página também salva, pra nada marcado se perder. Sem
 * JavaScript, o cartão abre igual (`<details>`), as caixas funcionam e o servidor recusa o excesso.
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
  const groups = groupPickerProducts(products);

  const box = (product: PickerProduct) => {
    const isChecked = checked.includes(product.id);
    return (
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
    );
  };

  return (
    <>
      {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles -- Safari tira a semântica de lista em grade. */}
      <ul role="list" className="grid gap-3 sm:grid-cols-2">
        {groups.map((group, index) => {
          const [only] = group.variants;
          return (
            <li key={group.key} className="min-w-0 has-[details[open]]:sm:col-span-2">
              {group.variants.length === 1 && only ? (
                <label
                  className={cn(
                    cardBase,
                    'cursor-pointer transition-[background-color,border-color,transform] duration-100 ease-fluid active:scale-[0.98] motion-reduce:active:scale-100',
                    'has-disabled:cursor-not-allowed has-disabled:opacity-50',
                    optionFocus,
                    optionChecked,
                  )}
                >
                  {box(only.product)}
                  <ProductPhoto url={only.product.imageUrl} eager={index < 4} />
                  <ProductFacts
                    title={only.product.title}
                    costCents={only.product.costCents}
                    fromPrice={Boolean(only.product.hasVariations)}
                    stock={only.product.stock}
                  />
                  <span
                    aria-hidden="true"
                    className="grid size-6 shrink-0 place-items-center self-start rounded-full border-[1.5px] border-muted-foreground text-primary-foreground group-has-checked/opt:border-primary group-has-checked/opt:bg-primary"
                  >
                    <CheckIcon className="hidden size-4 group-has-checked/opt:block" />
                  </span>
                </label>
              ) : (
                <VariantCard
                  group={group}
                  eager={index < 4}
                  checkedCount={
                    group.variants.filter(({ product }) => checked.includes(product.id)).length
                  }
                  box={box}
                />
              )}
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

function ProductPhoto({ url, eager }: { url: string | undefined; eager: boolean }) {
  return url ? (
    // oxlint-disable-next-line nextjs/no-img-element -- foto externa da SellBridge, sem otimização do Next.
    <img
      alt=""
      className="size-20 shrink-0 rounded-xl bg-muted object-contain"
      decoding="async"
      height={80}
      loading={eager ? 'eager' : 'lazy'}
      referrerPolicy="no-referrer"
      src={url}
      width={80}
    />
  ) : (
    <span aria-hidden="true" className="size-20 shrink-0 rounded-xl bg-muted" />
  );
}

function ProductFacts({
  title,
  costCents,
  fromPrice,
  stock,
  totalStock = false,
  extra,
}: {
  title: string;
  costCents: number;
  fromPrice: boolean;
  stock: number;
  totalStock?: boolean;
  extra?: ReactNode;
}) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="font-semibold wrap-anywhere">{title}</span>
      {extra}
      <span className="text-muted-foreground group-has-checked/opt:text-foreground/80">
        Custo {fromPrice ? 'a partir de ' : ''}
        {formatCentsBRL(costCents)}
      </span>
      <span className="text-muted-foreground group-has-checked/opt:text-foreground/80">
        {stock > 0
          ? `${totalStock ? 'Estoque total' : 'Estoque'} ${stockNumber.format(stock)}`
          : 'Sem estoque'}
      </span>
    </span>
  );
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * Um produto com várias cores e tamanhos. Fechado, mostra a primeira foto e o resumo; aberto,
 * uma linha por cor com os tamanhos pra marcar (ou só as cores, quando não há tamanho).
 */
function VariantCard({
  group,
  eager,
  checkedCount,
  box,
}: {
  group: ProductGroup<PickerProduct>;
  eager: boolean;
  checkedCount: number;
  box: (product: PickerProduct) => ReactNode;
}) {
  // Abre sozinho só na chegada, se já tem algo marcado: depois, quem abre e fecha é o admin.
  const [startOpen] = useState(checkedCount > 0);
  const variants = group.variants;
  const first = variants[0]?.product;
  const colors = [...new Set(variants.map((variant) => variant.color).filter(Boolean))];
  const sizes = [...new Set(variants.map((variant) => variant.size).filter(Boolean))];
  const costs = variants.map(({ product }) => product.costCents);
  const lowest = Math.min(...costs);
  const stock = variants.reduce((sum, { product }) => sum + Math.max(0, product.stock), 0);
  const summary = [
    colors.length ? plural(colors.length, 'cor', 'cores') : null,
    sizes.length ? plural(sizes.length, 'tamanho', 'tamanhos') : null,
  ]
    .filter(Boolean)
    .join(' · ');

  // Por cor; sem cor no nome, uma linha só com os tamanhos.
  const rows = new Map<string, ProductVariant<PickerProduct>[]>();
  for (const variant of variants) {
    const key = variant.color ?? '';
    rows.set(key, [...(rows.get(key) ?? []), variant]);
  }

  return (
    <details
      open={startOpen || undefined}
      className={cn(
        'group/card h-full rounded-2xl border-[1.5px] border-input bg-card text-body',
        optionChecked,
      )}
    >
      <summary className="flex min-h-24 cursor-pointer list-none items-center gap-3 rounded-2xl p-3 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <ProductPhoto url={first?.imageUrl} eager={eager} />
        <ProductFacts
          title={group.title}
          costCents={lowest}
          fromPrice={costs.some((cost) => cost !== lowest)}
          stock={stock}
          totalStock
          extra={
            <span className="font-medium text-link">
              {summary || plural(variants.length, 'opção', 'opções')}
              {checkedCount ? ` · ${plural(checkedCount, 'escolhida', 'escolhidas')}` : ''}
            </span>
          }
        />
        <ChevronDown
          aria-hidden="true"
          className="size-6 shrink-0 self-start text-muted-foreground transition-transform duration-150 group-open/card:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <fieldset className="flex flex-col gap-4 border-t border-border px-3 pt-4 pb-4">
        <legend className="sr-only">Variações de {group.title}</legend>
        {[...rows].map(([color, items]) => (
          <fieldset key={color || 'sem-cor'} className="flex min-w-0 flex-col gap-2">
            {color && sizes.length ? (
              <legend className="mb-2 font-semibold">{variantLabel(color)}</legend>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {items.map(({ product, color: itemColor, size }) => {
                const name =
                  sizes.length && size ? size : variantLabel(itemColor ?? size ?? product.title);
                return (
                  <Chip key={product.id} label={product.stock > 0 ? name : `${name} (sem estoque)`}>
                    {box(product)}
                  </Chip>
                );
              })}
            </div>
          </fieldset>
        ))}
      </fieldset>
    </details>
  );
}
