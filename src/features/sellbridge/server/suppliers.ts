import { z } from 'zod';
import { readSellBridge, sellBridgePageOptions, type SellBridgeOptions } from './client';

// These provider test records are marked active and approved in the live API.
const testSupplierNames = new Set(['teste', 'teste - não publicar']);

const supplierSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  niche: z.string(),
  description: z.string(),
  state: z.string(),
  city: z.string(),
  acceptWithinHours: z.number().int().nullish(),
  dispatchWithinHours: z.number().int().nullish(),
  active: z.boolean(),
  approvalStatus: z.string(),
  private: z.boolean(),
  ownerOrganizationId: z.string().nullable(),
});

const productSchema = z.object({
  id: z.uuid(),
  sku: z.string(),
  title: z.string(),
  color: z.string().nullable(),
  size: z.string().nullable(),
  costCents: z.number().int(),
  suggestedPriceCents: z.number().int().nullable(),
  stock: z.number().int(),
  active: z.boolean(),
  reviewStatus: z.string(),
});

export const paginationSchema = z.object({
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});

const supplierPageSchema = z.object({
  data: z.array(supplierSchema),
  pagination: paginationSchema,
});
const productPageSchema = z.object({ data: z.array(productSchema), pagination: paginationSchema });

type CatalogPage = {
  supplierPage: number;
  productPage: number;
  supplierId: string | undefined;
};

export async function readMemberSupplierCatalog(
  { supplierPage, productPage, supplierId }: CatalogPage,
  options?: SellBridgeOptions,
) {
  const requestOptions = { ...sellBridgePageOptions, ...options };
  const { result: directory } = await readSellBridge(
    '/suppliers',
    supplierPageSchema,
    new URLSearchParams({ page: String(supplierPage), pageSize: '20' }),
    requestOptions,
  );
  const suppliers = directory.data
    .filter(
      (supplier) =>
        supplier.active &&
        supplier.approvalStatus === 'approved' &&
        !supplier.private &&
        supplier.ownerOrganizationId === null &&
        !testSupplierNames.has(supplier.name.trim().normalize('NFC').toLocaleLowerCase('pt-BR')),
    )
    .map(
      ({ id, name, niche, description, city, state, acceptWithinHours, dispatchWithinHours }) => ({
        id,
        name,
        niche,
        description,
        city,
        state,
        ...(acceptWithinHours == null ? {} : { acceptWithinHours }),
        ...(dispatchWithinHours == null ? {} : { dispatchWithinHours }),
      }),
    );

  if (!supplierId) {
    return { kind: 'directory' as const, suppliers, pagination: directory.pagination };
  }

  // Revalida o catálogo no servidor antes de consultar produtos, inclusive em acesso direto.
  const supplier = suppliers.find((entry) => entry.id === supplierId);

  if (!supplier) {
    return { kind: 'missing' as const };
  }

  const { result } = await readSellBridge(
    `/suppliers/${supplier.id}/products`,
    productPageSchema,
    new URLSearchParams({ page: String(productPage), pageSize: '20' }),
    requestOptions,
  );
  const products = result.data
    .filter((product) => product.active && product.reviewStatus === 'approved')
    .map(({ id, title, sku, color, size, costCents, suggestedPriceCents, stock }) => ({
      id,
      title,
      sku,
      color,
      size,
      costCents,
      suggestedPriceCents,
      stock,
    }));

  return { kind: 'products' as const, supplier, products, pagination: result.pagination };
}
