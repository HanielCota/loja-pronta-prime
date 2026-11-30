type SavedProduct = { id: string; title: string };
type SupplierChoice = SavedProduct & { hasVariations: boolean };

export type ResolvedSupplierChoice = { requestedId: string; product: SupplierChoice };
export type SavedSupplierProduct = SavedProduct & { hasVariations?: boolean };

export function resolveSavedSupplierChoices(
  saved: readonly SavedProduct[],
  resolved: readonly ResolvedSupplierChoice[],
) {
  const byRequestedId = new Map(resolved.map(({ requestedId, product }) => [requestedId, product]));
  const products = new Map<string, SavedSupplierProduct>();

  for (const entry of saved) {
    const product = byRequestedId.get(entry.id) ?? entry;
    products.set(product.id, product);
  }

  return [...products.values()];
}
