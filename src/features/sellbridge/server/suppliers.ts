import { z } from 'zod';
import { toSafeWebUrl } from '@/lib/urls';
import {
  readSellBridge,
  SellBridgeError,
  sellBridgeOrganizationId,
  sellBridgePageOptions,
  type SellBridgeOptions,
} from './client';

// These provider test records are marked active and approved in the live API.
const testSupplierNames = new Set(['teste', 'teste - não publicar']);
const productPageSize = '20';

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
  organizationId: sellBridgeOrganizationId.nullish().catch(undefined),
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
const catalogPhotoSchema = z.object({
  id: z.uuid(),
  supplier: z.object({ id: z.uuid() }),
  imageUrls: z.array(z.string()).catch([]),
});
const catalogPhotoPageSchema = z.object({ data: z.array(catalogPhotoSchema) });
const catalogPhotoDetailSchema = z.object({ data: catalogPhotoSchema });

type CatalogPage = {
  supplierPage: number;
  productPage: number;
  supplierId: string | undefined;
  includePhotos?: boolean;
};

export async function readMemberSupplierCatalog(
  { supplierPage, productPage, supplierId, includePhotos }: CatalogPage,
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
    new URLSearchParams({ page: String(productPage), pageSize: productPageSize }),
    requestOptions,
  );
  const approved = result.data.filter(
    (product) => product.active && product.reviewStatus === 'approved',
  );
  const organizationId = includePhotos
    ? directory.data.find(({ id }) => id === supplier.id)?.organizationId
    : undefined;
  const photos =
    organizationId && approved.length
      ? await readSupplierPhotos(
          organizationId,
          supplier.id,
          productPage,
          approved.map(({ id }) => id),
          requestOptions,
        )
      : undefined;
  const products = approved.map(
    ({ id, title, sku, color, size, costCents, suggestedPriceCents, stock }) => ({
      id,
      title,
      sku,
      color,
      size,
      costCents,
      suggestedPriceCents,
      stock,
      imageUrl: photos?.get(id),
    }),
  );

  return { kind: 'products' as const, supplier, products, pagination: result.pagination };
}

async function readSupplierPhotos(
  organizationId: string,
  supplierId: string,
  page: number,
  productIds: string[],
  options: SellBridgeOptions,
) {
  const path = `/organizations/${encodeURIComponent(organizationId)}/catalog/products` as const;
  const query = new URLSearchParams({
    supplierId,
    page: String(page),
    pageSize: productPageSize,
    sort: 'title',
  });
  const photos = new Map<string, string | undefined>();
  const wanted = new Set(productIds);

  try {
    const { result } = await readSellBridge(path, catalogPhotoPageSchema, query, options);

    for (const product of result.data) {
      if (product.supplier.id === supplierId && wanted.has(product.id)) {
        photos.set(product.id, firstPhotoUrl(product.imageUrls));
      }
    }

    // The catalog omits inactive products, which can shift the two lists out of alignment.
    const missing = productIds.filter((id) => !photos.has(id));
    await Promise.all(
      missing.map(async (id) => {
        try {
          const { result: detail } = await readSellBridge(
            `${path}/${id}`,
            catalogPhotoDetailSchema,
            undefined,
            options,
          );

          if (detail.data.id === id && detail.data.supplier.id === supplierId) {
            photos.set(id, firstPhotoUrl(detail.data.imageUrls));
          }
        } catch (error) {
          if (!(error instanceof SellBridgeError)) {
            throw error;
          }
        }
      }),
    );
  } catch (error) {
    if (!(error instanceof SellBridgeError)) {
      throw error;
    }
  }

  return photos;
}

function firstPhotoUrl(urls: string[]) {
  for (const url of urls) {
    const safeUrl = toSafeWebUrl(url);

    if (safeUrl?.startsWith('https://')) {
      return safeUrl;
    }
  }

  return undefined;
}
