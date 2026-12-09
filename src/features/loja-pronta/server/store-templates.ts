import { asc, desc, eq } from 'drizzle-orm';
import { SellBridgeError } from '@/features/sellbridge/server/client';
import { readMemberSupplierCatalog } from '@/features/sellbridge/server/suppliers';
import { db } from '@/server/db';
import { storeTemplates } from '@/server/db/schema';
import type { StoreTemplateInput, StoreTemplateProduct } from '../store-templates';

export type StoreTemplate = typeof storeTemplates.$inferSelect;

export async function listStoreTemplates(): Promise<StoreTemplate[]> {
  return db
    .select()
    .from(storeTemplates)
    .orderBy(asc(storeTemplates.niche), desc(storeTemplates.updatedAt));
}

export async function getStoreTemplate(id: string): Promise<StoreTemplate | null> {
  const [row] = await db.select().from(storeTemplates).where(eq(storeTemplates.id, id)).limit(1);
  return row ?? null;
}

export async function createStoreTemplate(input: StoreTemplateInput, createdBy: string) {
  const [row] = await db
    .insert(storeTemplates)
    .values({ ...input, createdBy })
    .returning({ id: storeTemplates.id });
  return row?.id ?? null;
}

export async function updateStoreTemplate(id: string, input: StoreTemplateInput) {
  const rows = await db
    .update(storeTemplates)
    .set(input)
    .where(eq(storeTemplates.id, id))
    .returning({ id: storeTemplates.id });
  return rows.length > 0;
}

export async function deleteStoreTemplate(id: string) {
  await db.delete(storeTemplates).where(eq(storeTemplates.id, id));
}

/**
 * A mesma leitura da SellBridge que a aluna usa (fornecedores aprovados e produtos agrupados por
 * variação), pra o modelo só ter o que ela também consegue escolher. Erro da SellBridge vira um
 * código, e a tela mostra o aviso certo.
 */
export async function readTemplateCatalog(page: {
  supplierPage: number;
  productPage: number;
  supplierId: string | undefined;
  selectedIds: string[];
}) {
  return readMemberSupplierCatalog({
    supplierPage: page.supplierPage,
    productPage: page.productPage,
    supplierId: page.supplierId,
    includePhotos: true,
    grouped: true,
    selectedIds: page.selectedIds,
  }).catch((error: unknown) => {
    if (error instanceof SellBridgeError) return { kind: 'error' as const, code: error.code };
    throw error;
  });
}

/**
 * Confere na SellBridge os produtos marcados e devolve o nome de cada um. Recusa se o fornecedor
 * saiu da lista ou se algum produto não voltou (inativo, de outro fornecedor ou inventado).
 */
export async function confirmTemplateProducts(
  supplierPage: number,
  supplierId: string,
  ids: string[],
): Promise<
  | { ok: true; supplier: { id: string; name: string }; products: StoreTemplateProduct[] }
  | { ok: false; reason: 'supplier' | 'products' | 'sellbridge' }
> {
  const result = await readTemplateCatalog({
    supplierPage,
    productPage: 1,
    supplierId,
    selectedIds: ids,
  });
  if (result.kind === 'error') return { ok: false, reason: 'sellbridge' };
  if (result.kind !== 'products') return { ok: false, reason: 'supplier' };
  const byRequest = new Map(result.selected.map((item) => [item.requestedId, item.product]));
  const products = ids.map((id) => byRequest.get(id));
  if (products.some((product) => !product)) return { ok: false, reason: 'products' };
  // Duas variações do mesmo produto viram um produto só.
  const unique = [
    ...new Map(
      products.flatMap((product) => (product ? [[product.id, product.title] as const] : [])),
    ),
  ].map(([id, title]) => ({ id, title }));
  return {
    ok: true,
    supplier: { id: result.supplier.id, name: result.supplier.name },
    products: unique,
  };
}

export async function setStoreTemplateProducts(
  id: string,
  supplier: { id: string; name: string } | null,
  products: StoreTemplateProduct[],
) {
  const rows = await db
    .update(storeTemplates)
    .set({ supplierId: supplier?.id ?? null, supplierName: supplier?.name ?? null, products })
    .where(eq(storeTemplates.id, id))
    .returning({ id: storeTemplates.id });
  return rows.length > 0;
}
