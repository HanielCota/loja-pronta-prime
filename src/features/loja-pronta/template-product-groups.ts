/**
 * Alguns fornecedores cadastram cada cor e cada tamanho como um produto separado na SellBridge
 * ("CHINELO KN SLIN - AZUL 36", "CHINELO KN SLIN - AZUL 37"...). Pra o admin escolher sem rolar
 * dezenas de cartões iguais, a tela junta pelo nome antes do " - " e separa o resto em cor e
 * tamanho. Cada variação continua sendo um produto da SellBridge: é ela que vai pro modelo.
 */

export type GroupableProduct = {
  id: string;
  title: string;
  imageUrl?: string | undefined;
  costCents: number;
  stock: number;
  hasVariations?: boolean | undefined;
};

export type ProductVariant<T extends GroupableProduct = GroupableProduct> = {
  product: T;
  color: string | null;
  size: string | null;
};

export type ProductGroup<T extends GroupableProduct = GroupableProduct> = {
  key: string;
  title: string;
  variants: ProductVariant<T>[];
};

// Tamanho no fim do nome: numeração (36, 38/39, 17/18) ou letra (P, M, G, GG...).
const SIZE = /^(?:\d{1,2}(?:\/\d{1,2})?|PP|P|M|G|GG|XG|XGG|EG|EGG|U|UN|ÚNICO|UNICO)$/iu;
const SEPARATOR = ' - ';

const tidy = (value: string) => value.normalize('NFC').replace(/\s+/g, ' ').trim();

/** "CHINELO KN SLIN - AZUL 36" vira nome "CHINELO KN SLIN", cor "AZUL" e tamanho "36". */
export function splitVariantTitle(title: string): {
  base: string;
  color: string | null;
  size: string | null;
} {
  const clean = tidy(title);
  const at = clean.lastIndexOf(SEPARATOR);
  if (at <= 0) return { base: clean, color: null, size: null };
  const base = clean.slice(0, at).trim();
  const rest = clean.slice(at + SEPARATOR.length).trim();
  if (!base || !rest) return { base: clean, color: null, size: null };
  const words = rest.split(' ');
  const last = words.at(-1) ?? '';
  if (SIZE.test(last)) {
    const color = words.slice(0, -1).join(' ');
    return { base, color: color || null, size: last };
  }
  return { base, color: rest, size: null };
}

/** A chave que junta as variações: o nome sem diferença de espaço ou maiúscula. */
export function groupKey(title: string) {
  return splitVariantTitle(title).base.toLocaleUpperCase('pt-BR');
}

/**
 * Junta as variações na ordem em que aparecem. Produto que a SellBridge já agrupa (com
 * variações dela) ou sem cor/tamanho no nome fica sozinho no próprio cartão.
 */
export function groupPickerProducts<T extends GroupableProduct>(
  products: readonly T[],
): ProductGroup<T>[] {
  const groups = new Map<string, ProductGroup<T>>();
  for (const product of products) {
    const split = product.hasVariations
      ? { base: tidy(product.title), color: null, size: null }
      : splitVariantTitle(product.title);
    const own = product.hasVariations || (split.color === null && split.size === null);
    const key = own ? `id:${product.id}` : `name:${split.base.toLocaleUpperCase('pt-BR')}`;
    const variant = { product, color: split.color, size: split.size };
    const group = groups.get(key);
    if (group) group.variants.push(variant);
    else
      groups.set(key, { key, title: own ? tidy(product.title) : split.base, variants: [variant] });
  }
  return [...groups.values()];
}

/**
 * As páginas da SellBridge cortam um produto no meio (um chinelo com 25 variações não cabe em
 * uma). Esta página mostra o produto inteiro que começa nela: tira do começo o que continua o
 * último produto da página anterior e completa o último com o começo da próxima.
 */
export function wholeGroupsOnPage<T extends GroupableProduct>(page: {
  items: readonly T[];
  /** O último item da página anterior, ou nada na primeira página. */
  previous: T | null;
  /** Os itens da próxima página, ou nada na última. */
  next: readonly T[];
}): T[] {
  const keyOf = (item: T) => (item.hasVariations ? `id:${item.id}` : groupKey(item.title));
  let start = 0;
  if (page.previous) {
    const carried = keyOf(page.previous);
    while (start < page.items.length && keyOf(page.items[start] as T) === carried) start++;
  }
  const items = page.items.slice(start);
  const last = page.items.at(-1);
  // Uma página toda do mesmo produto que começou antes já foi mostrada na anterior.
  if (!last || items.length === 0) return items;
  const open = keyOf(last);
  const tail: T[] = [];
  for (const item of page.next) {
    if (keyOf(item) !== open) break;
    tail.push(item);
  }
  return [...items, ...tail];
}

/** Primeira letra maiúscula: "ROSA BEBÊ" vira "Rosa bebê", pra ler rápido nos botões. */
export function variantLabel(value: string) {
  const lower = value.toLocaleLowerCase('pt-BR');
  return lower.charAt(0).toLocaleUpperCase('pt-BR') + lower.slice(1);
}
