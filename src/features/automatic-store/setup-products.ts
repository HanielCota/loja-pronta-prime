import { removeEmojis } from '@/lib/text';

// Os limites são os do SellBridge (`POST /store-setups`): um produto fora deles faz o pedido
// inteiro voltar com `validation_failed` e a loja não publica nada.
const TITLE_MIN_LENGTH = 10;
const TITLE_MAX_LENGTH = 60;
const DESCRIPTION_MIN_LENGTH = 20;
const DESCRIPTION_MAX_LENGTH = 5000;
const MAX_PRICE_CENTS = 100_000_000;

export type TemplateProduct = { id: string; title: string };
export type SupplierChoice = {
  /** O ID guardado no modelo, como foi pedido ao fornecedor. */
  requestedId: string;
  /** O ID que o fornecedor usa agora: um ID antigo de combinação vira o do produto com grade. */
  id: string;
  title: string;
  hasVariations?: boolean | undefined;
  description?: string | undefined;
  suggestedPriceCents?: number | null | undefined;
};

export type SetupProduct = {
  productId: string;
  title: string;
  description: string;
  priceCents: number;
};

export type AutomaticSetupRequest = {
  subject: string;
  supplierId: string;
  mode: 'automatic';
  products: SetupProduct[];
  profile?: {
    name?: string;
    description?: string;
    /** O logo da marca da aluna, já reduzido pro limite do SellBridge (ver server/setup-logo.ts). */
    logo?: { mime: 'image/jpeg'; base64: string };
  };
  /** O desconto do modelo: o SellBridge cria a promoção na Shopee quando os produtos estão no ar. */
  promotion?: { discountPercent: number };
};

/**
 * A primeira descrição que o SellBridge aceita: a do fornecedor, o título ou os dois juntos.
 * Sem emoji: o SellBridge recusa emoji na descrição, e o título do fornecedor pode ter.
 */
function setupDescription(title: string, rawDescription: string) {
  const description = removeEmojis(rawDescription);
  const plainTitle = removeEmojis(title);
  const candidates = [
    description,
    plainTitle,
    description === '' ? '' : `${plainTitle}. ${description}`,
  ];
  const chosen = candidates.find((text) => text.length >= DESCRIPTION_MIN_LENGTH);
  return chosen?.slice(0, DESCRIPTION_MAX_LENGTH).trim();
}

/**
 * Monta os produtos da loja automática a partir do modelo sorteado e do que o fornecedor mostra
 * agora. Produto que sumiu do fornecedor, está sem preço sugerido, tem grade sem a publicação
 * com grade ligada ou não cabe nos limites do SellBridge fica de fora: a montagem não inventa
 * preço nem texto, e um produto recusado derrubaria a loja inteira.
 */
export function buildSetupProducts(
  template: readonly TemplateProduct[],
  choices: readonly SupplierChoice[],
  options: { variationsAllowed: boolean },
): SetupProduct[] {
  const byRequestedId = new Map(choices.map((choice) => [choice.requestedId, choice]));
  const products: SetupProduct[] = [];
  const used = new Set<string>();
  for (const item of template) {
    const choice = byRequestedId.get(item.id);
    const price = choice?.suggestedPriceCents;
    if (choice === undefined || price === null || price === undefined) continue;
    if (Number.isSafeInteger(price) === false || price <= 0 || price > MAX_PRICE_CENTS) continue;
    if (choice.hasVariations === true && options.variationsAllowed === false) continue;
    // Duas combinações antigas do mesmo produto viram um produto só: o SellBridge recusa repetido.
    if (used.has(choice.id)) continue;
    const title = (choice.title.trim() === '' ? item.title : choice.title)
      .trim()
      .slice(0, TITLE_MAX_LENGTH)
      .trim();
    if (title.length < TITLE_MIN_LENGTH) continue;
    const description = setupDescription(title, choice.description?.trim() ?? '');
    if (description === undefined) continue;
    used.add(choice.id);
    products.push({ productId: choice.id, title, description, priceCents: price });
  }
  return products;
}
