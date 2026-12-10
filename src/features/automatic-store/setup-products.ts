const TITLE_MAX_LENGTH = 60;
const DESCRIPTION_MAX_LENGTH = 5000;
const MAX_PRICE_CENTS = 100_000_000;

export type TemplateProduct = { id: string; title: string };
export type SupplierChoice = {
  id: string;
  title: string;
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
  profile?: { name?: string; description?: string };
};

/**
 * Monta os produtos da loja automática a partir do modelo sorteado e do que o fornecedor mostra
 * agora. Produto que sumiu do fornecedor ou está sem preço sugerido fica de fora: a montagem não
 * inventa preço.
 */
export function buildSetupProducts(
  template: readonly TemplateProduct[],
  choices: readonly SupplierChoice[],
): SetupProduct[] {
  const byId = new Map(choices.map((choice) => [choice.id, choice]));
  const products: SetupProduct[] = [];
  for (const item of template) {
    const choice = byId.get(item.id);
    const price = choice?.suggestedPriceCents;
    if (choice === undefined || price === null || price === undefined) continue;
    if (Number.isSafeInteger(price) === false || price <= 0 || price > MAX_PRICE_CENTS) continue;
    const title = (choice.title.trim() === '' ? item.title : choice.title).trim();
    const description = choice.description?.trim() ?? '';
    products.push({
      productId: item.id,
      title: title.slice(0, TITLE_MAX_LENGTH),
      description: (description === '' ? title : description).slice(0, DESCRIPTION_MAX_LENGTH),
      priceCents: price,
    });
  }
  return products;
}
