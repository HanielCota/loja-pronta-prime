import { z } from 'zod';
import { toSafeWebUrl } from '@/lib/urls';
import { SELLBRIDGE_MAX_PAGE } from '../catalog-links';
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
const supplierChoiceSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  hasVariations: z.boolean(),
  description: z.string().optional(),
  suggestedPriceCents: z.number().int().nullable().optional(),
});
const groupedProductPageSchema = z.object({
  data: z.array(
    supplierChoiceSchema.extend({
      sku: z.string().nullable(),
      color: z.string().nullable(),
      size: z.string().nullable(),
      costCents: z.number().int(),
      suggestedPriceCents: z.number().int().nullable(),
      stock: z.number().int().nonnegative(),
      imageUrls: z.array(z.string()),
      variations: z.array(
        z.object({ id: z.uuid(), color: z.string().nullable(), size: z.string().nullable() }),
      ),
    }),
  ),
  selected: z.array(z.object({ requestedId: z.uuid(), product: supplierChoiceSchema })),
  groupedShopeePublicationEnabled: z.boolean().default(false),
  pagination: paginationSchema,
});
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
  savedSupplier?: { id: string; page: number };
  grouped?: boolean;
  selectedIds?: string[];
  /** Itens por página na lista agrupada (a SellBridge aceita até 100). */
  pageSize?: number;
};

type AvailabilityCheck = { expiresAt: number; page: Promise<number | null> };
const runtime = globalThis as typeof globalThis & {
  sellBridgeProductAvailability?: Map<string, AvailabilityCheck>;
};
const productAvailability = (runtime.sellBridgeProductAvailability ??= new Map());

async function readPublicSuppliers(page: number, options: SellBridgeOptions) {
  const { result: directory } = await readSellBridge(
    '/suppliers',
    supplierPageSchema,
    new URLSearchParams({ page: String(page), pageSize: '20' }),
    options,
  );
  return {
    pagination: directory.pagination,
    suppliers: directory.data.filter(
      (supplier) =>
        supplier.active &&
        supplier.approvalStatus === 'approved' &&
        !supplier.private &&
        supplier.ownerOrganizationId === null &&
        !testSupplierNames.has(supplier.name.trim().normalize('NFC').toLocaleLowerCase('pt-BR')),
    ),
  };
}

function memberSupplier({
  id,
  name,
  niche,
  description,
  city,
  state,
  acceptWithinHours,
  dispatchWithinHours,
}: z.infer<typeof supplierSchema>) {
  return {
    id,
    name,
    niche,
    description,
    city,
    state,
    ...(acceptWithinHours == null ? {} : { acceptWithinHours }),
    ...(dispatchWithinHours == null ? {} : { dispatchWithinHours }),
  };
}

async function readApprovedProductPage(
  supplierId: string,
  page: number,
  options: SellBridgeOptions,
  grouped: boolean,
  selectedIds: string[] = [],
  pageSize = productPageSize,
) {
  try {
    if (grouped) {
      const { result } = await readGroupedProductPage(
        supplierId,
        page,
        pageSize,
        selectedIds,
        options,
      );
      return {
        products: result.data,
        selected: result.selected,
        groupedShopeePublicationEnabled: result.groupedShopeePublicationEnabled,
        pagination: result.pagination,
      };
    }

    const { result } = await readSellBridge(
      `/suppliers/${supplierId}/products`,
      productPageSchema,
      new URLSearchParams({ page: String(page), pageSize: productPageSize }),
      options,
    );
    return {
      products: result.data.filter(
        (product) => product.active && product.reviewStatus === 'approved',
      ),
      selected: [],
      groupedShopeePublicationEnabled: false,
      pagination: result.pagination,
    };
  } catch (error) {
    if (!grouped && error instanceof SellBridgeError && error.code === 'not_found') {
      return null;
    }

    throw error;
  }
}

function readGroupedProductPage(
  supplierId: string,
  page: number,
  pageSize: string,
  selectedIds: string[],
  options: SellBridgeOptions,
) {
  const query = new URLSearchParams({ page: String(page), pageSize });

  if (selectedIds.length) {
    query.set('selected', selectedIds.join(','));
  }

  return readSellBridge(
    `/suppliers/${supplierId}/choices`,
    groupedProductPageSchema,
    query,
    options,
  );
}

/** Uma página crua da lista agrupada: o modelo de loja usa pra completar produtos cortados. */
export async function readGroupedChoices(
  supplierId: string,
  page: number,
  pageSize: number,
  options = sellBridgePageOptions,
) {
  const { result } = await readGroupedProductPage(supplierId, page, String(pageSize), [], options);
  return result.data.map(({ imageUrls, description: _description, ...choice }) => ({
    ...choice,
    imageUrl: firstPhotoUrl(imageUrls),
  }));
}

export async function readGroupedSupplierSelections(
  supplierId: string,
  selectedIds: string[],
  options = sellBridgePageOptions,
) {
  const { result } = await readGroupedProductPage(supplierId, 1, '1', selectedIds, options);
  return result;
}

// A lista crua de produtos traz rascunhos: um fornecedor chegou com 290 páginas só de rascunho.
// Varrer tudo gastava o limite de 60 consultas por minuto da chave, que é o mesmo pra todas as
// alunas, e o catálogo passava a mostrar erro em todas as telas. As escolhas agrupadas só trazem
// produtos aprovados, então uma consulta curta diz se vale procurar, e a busca tem um teto.
const MAX_PRODUCT_SCAN_PAGES = 5;

async function hasApprovedChoices(supplierId: string, options: SellBridgeOptions) {
  try {
    const { result } = await readGroupedProductPage(supplierId, 1, '1', [], options);
    return result.pagination.total > 0;
  } catch (error) {
    // Sem as escolhas agrupadas, a busca limitada abaixo ainda decide.
    if (error instanceof SellBridgeError && error.code === 'not_found') {
      return true;
    }

    throw error;
  }
}

async function firstAvailableProductPage(
  supplierId: string,
  options: SellBridgeOptions,
  grouped: boolean,
  checked?: {
    page: number;
    result: NonNullable<Awaited<ReturnType<typeof readApprovedProductPage>>>;
  },
) {
  if (!grouped && !(await hasApprovedChoices(supplierId, options))) {
    return null;
  }

  let lastPage = Math.max(1, checked?.result.pagination.totalPages ?? 1);
  const scanLimit = grouped ? SELLBRIDGE_MAX_PAGE : MAX_PRODUCT_SCAN_PAGES;

  for (let page = 1; page <= Math.min(lastPage, scanLimit); page++) {
    const result =
      checked?.page === page
        ? checked.result
        : await readApprovedProductPage(supplierId, page, options, grouped);

    if (!result) {
      return null;
    }

    if (result.products.length) {
      return page;
    }

    lastPage = result.pagination.totalPages;
  }

  return null;
}

// Directory checks share the provider's quota. Opening a supplier still checks its products live.
function availabilityKey(supplierId: string, grouped: boolean) {
  return grouped ? `choices:${supplierId}` : supplierId;
}

function cachedFirstAvailableProductPage(supplierId: string, grouped: boolean) {
  const key = availabilityKey(supplierId, grouped);
  const cached = productAvailability.get(key);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.page;
  }

  if (productAvailability.size >= 200) {
    const oldest = productAvailability.keys().next().value;

    if (oldest) {
      productAvailability.delete(oldest);
    }
  }

  const check = {
    expiresAt: Date.now() + 60_000,
    page: firstAvailableProductPage(supplierId, sellBridgePageOptions, grouped).catch(
      (error: unknown) => {
        if (productAvailability.get(key) === check) {
          productAvailability.delete(key);
        }

        throw error;
      },
    ),
  };
  productAvailability.set(key, check);
  return check.page;
}

export async function readMemberSupplierCatalog(
  {
    supplierPage,
    productPage,
    supplierId,
    includePhotos,
    savedSupplier,
    grouped = false,
    selectedIds,
    pageSize,
  }: CatalogPage,
  options?: SellBridgeOptions,
) {
  const requestOptions = { ...sellBridgePageOptions, ...options };
  const directory = await readPublicSuppliers(supplierPage, requestOptions);

  if (!supplierId) {
    const checkAvailability = options
      ? (id: string) => firstAvailableProductPage(id, requestOptions, grouped)
      : (id: string) => cachedFirstAvailableProductPage(id, grouped);
    const available = await Promise.all(
      directory.suppliers.map(async (supplier) => {
        const firstProductPage = await checkAvailability(supplier.id);
        return firstProductPage === null ? null : { ...memberSupplier(supplier), firstProductPage };
      }),
    );
    const suppliers = available.filter((supplier) => supplier !== null);
    let savedProductPage = null;

    if (savedSupplier?.page === supplierPage) {
      savedProductPage =
        suppliers.find(({ id }) => id === savedSupplier.id)?.firstProductPage ?? null;
    } else if (savedSupplier) {
      const savedDirectory = await readPublicSuppliers(savedSupplier.page, requestOptions);

      if (savedDirectory.suppliers.some(({ id }) => id === savedSupplier.id)) {
        savedProductPage = await checkAvailability(savedSupplier.id);
      }
    }

    return {
      kind: 'directory' as const,
      suppliers,
      savedProductPage,
      pagination: directory.pagination,
    };
  }

  // Revalida o catálogo no servidor antes de consultar produtos, inclusive em acesso direto.
  const supplier = directory.suppliers.find((entry) => entry.id === supplierId);

  if (!supplier) {
    return { kind: 'missing' as const };
  }

  const result = await readApprovedProductPage(
    supplier.id,
    productPage,
    requestOptions,
    grouped,
    selectedIds,
    pageSize === undefined ? undefined : String(pageSize),
  );
  const firstProductPage = result?.products.length
    ? productPage
    : result &&
      (await firstAvailableProductPage(supplier.id, requestOptions, grouped, {
        page: productPage,
        result,
      }));

  if (!result || firstProductPage === null) {
    if (!options) {
      productAvailability.delete(availabilityKey(supplier.id, grouped));
    }

    return { kind: 'empty' as const };
  }

  const organizationId = includePhotos && !grouped ? supplier.organizationId : undefined;
  const photos =
    organizationId && result.products.length
      ? await readSupplierPhotos(
          organizationId,
          supplier.id,
          productPage,
          result.products.map(({ id }) => id),
          requestOptions,
        )
      : undefined;
  const products = result.products.map((product) => {
    const { id, title, sku, color, size, costCents, suggestedPriceCents, stock } = product;
    const choice = 'variations' in product ? product : undefined;
    return {
      id,
      title,
      sku,
      color,
      size,
      costCents,
      suggestedPriceCents,
      stock,
      imageUrl: choice && includePhotos ? firstPhotoUrl(choice.imageUrls) : photos?.get(id),
      ...(choice ? { hasVariations: choice.hasVariations, variations: choice.variations } : {}),
    };
  });

  return {
    kind: 'products' as const,
    supplier: memberSupplier(supplier),
    products,
    selected: result.selected,
    groupedShopeePublicationEnabled: result.groupedShopeePublicationEnabled,
    firstProductPage,
    pagination: result.pagination,
  };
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
