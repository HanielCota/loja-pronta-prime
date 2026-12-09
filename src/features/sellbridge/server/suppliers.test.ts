import { expect, mock, test } from 'bun:test';
import { readMemberSupplierCatalog } from './suppliers';

const openId = 'a26d2f5f-4d6b-4e2d-8d8c-c525657ecd9d';
const privateId = 'b26d2f5f-4d6b-4e2d-8d8c-c525657ecd9d';
const testId = 'f26d2f5f-4d6b-4e2d-8d8c-c525657ecd9d';
const publicSupplier = {
  id: openId,
  name: 'Public supplier',
  city: 'São Paulo',
  state: 'SP',
  niche: 'Home',
  description: 'Public description',
  active: true,
  private: false,
  ownerOrganizationId: null,
  approvalStatus: 'approved',
};
const publicProduct = {
  id: openId,
  sku: 'AB-01',
  title: 'Approved product',
  color: null,
  size: null,
  costCents: 1000,
  suggestedPriceCents: 1500,
  stock: 0,
  active: true,
  reviewStatus: 'approved',
};

// As escolhas agrupadas só contam produtos aprovados: é o que diz se vale varrer a lista crua.
function choicesPage(total: number) {
  return Response.json({
    data: [],
    selected: [],
    pagination: { page: 1, pageSize: 1, total, totalPages: 1 },
  });
}

function catalogPhoto(id: string, supplierId: string, imageUrls: string[]) {
  return { id, supplier: { id: supplierId }, imageUrls };
}

test('filters restricted suppliers and blocks direct lookup before fetching their products', async () => {
  const oldKey = process.env.SELLBRIDGE_DEV_API_KEY;
  process.env.SELLBRIDGE_DEV_API_KEY = 'sb_dev_test';

  const fetcher = mock(async (url: string) => {
    if (new URL(url).pathname === '/api/dev/v1/suppliers') {
      return Response.json({
        data: [
          publicSupplier,
          { ...publicSupplier, id: privateId, private: true },
          {
            ...publicSupplier,
            id: 'c26d2f5f-4d6b-4e2d-8d8c-c525657ecd9d',
            ownerOrganizationId: privateId,
          },
          { ...publicSupplier, id: 'd26d2f5f-4d6b-4e2d-8d8c-c525657ecd9d', active: false },
          {
            ...publicSupplier,
            id: 'e26d2f5f-4d6b-4e2d-8d8c-c525657ecd9d',
            approvalStatus: 'pending',
          },
          { ...publicSupplier, id: testId, name: 'Teste - não publicar' },
          { ...publicSupplier, id: '026d2f5f-4d6b-4e2d-8d8c-c525657ecd9d', name: 'TESTE' },
        ],
        pagination: { page: 1, pageSize: 20, total: 7, totalPages: 1 },
      });
    }

    if (new URL(url).pathname.endsWith('/choices')) {
      return choicesPage(1);
    }

    return Response.json({
      data: [
        publicProduct,
        { ...publicProduct, id: privateId, active: false },
        { ...publicProduct, id: privateId, reviewStatus: 'pending' },
      ],
      pagination: { page: 2, pageSize: 20, total: 23, totalPages: 2 },
    });
  });

  try {
    const params = { supplierPage: 1, productPage: 2 };
    const directory = await readMemberSupplierCatalog(
      { ...params, supplierId: undefined },
      { fetcher },
    );
    expect(directory).toMatchObject({ kind: 'directory', suppliers: [{ id: openId }] });

    const privateCatalog = await readMemberSupplierCatalog(
      { ...params, supplierId: privateId },
      { fetcher },
    );
    expect(privateCatalog).toEqual({ kind: 'missing' });

    const testCatalog = await readMemberSupplierCatalog(
      { ...params, supplierId: testId },
      { fetcher },
    );
    expect(testCatalog).toEqual({ kind: 'missing' });
    expect(fetcher).toHaveBeenCalledTimes(5);

    const publicCatalog = await readMemberSupplierCatalog(
      { ...params, supplierId: openId },
      { fetcher },
    );
    expect(publicCatalog).toMatchObject({ kind: 'products', products: [{ id: openId, stock: 0 }] });
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe(
      `https://app.sellbridge.com.br/api/dev/v1/suppliers/${openId}/products?page=2&pageSize=20`,
    );
  } finally {
    if (oldKey === undefined) {
      delete process.env.SELLBRIDGE_DEV_API_KEY;
    } else {
      process.env.SELLBRIDGE_DEV_API_KEY = oldKey;
    }
  }
});

test('hides suppliers without approved products and finds products on later pages', async () => {
  const oldKey = process.env.SELLBRIDGE_DEV_API_KEY;
  process.env.SELLBRIDGE_DEV_API_KEY = 'sb_dev_test';
  const emptyId = privateId;
  const unavailableId = testId;
  const fetcher = mock(async (input: string) => {
    const { pathname, searchParams } = new URL(input);
    const page = Number(searchParams.get('page'));
    const pagination = { page, pageSize: 20, total: 0, totalPages: 1 };

    if (pathname === '/api/dev/v1/suppliers') {
      return Response.json({
        data:
          page === 1
            ? [
                { ...publicSupplier, id: emptyId },
                { ...publicSupplier, id: unavailableId },
              ]
            : [publicSupplier],
        pagination: { ...pagination, total: 21, totalPages: 2 },
      });
    }

    if (pathname.endsWith('/choices')) {
      return choicesPage(pathname.includes(openId) ? 1 : 0);
    }

    if (pathname === `/api/dev/v1/suppliers/${emptyId}/products`) {
      return Response.json({ data: [], pagination });
    }

    if (pathname === `/api/dev/v1/suppliers/${unavailableId}/products`) {
      return Response.json({
        data: [
          { ...publicProduct, active: false },
          { ...publicProduct, reviewStatus: 'pending' },
        ],
        pagination: { ...pagination, total: 2 },
      });
    }

    expect(pathname).toBe(`/api/dev/v1/suppliers/${openId}/products`);
    return Response.json({
      data: page === 1 ? [{ ...publicProduct, active: false }] : [publicProduct],
      pagination: { ...pagination, total: 21, totalPages: 2 },
    });
  });

  try {
    const params = { supplierPage: 1, productPage: 1, supplierId: undefined };
    const firstPage = await readMemberSupplierCatalog(
      { ...params, savedSupplier: { id: openId, page: 2 } },
      { fetcher },
    );
    expect(firstPage).toMatchObject({
      kind: 'directory',
      suppliers: [],
      savedProductPage: 2,
      pagination: { totalPages: 2 },
    });

    const secondPage = await readMemberSupplierCatalog(
      { ...params, supplierPage: 2, savedSupplier: { id: emptyId, page: 1 } },
      { fetcher },
    );
    expect(secondPage).toMatchObject({
      kind: 'directory',
      suppliers: [{ id: openId, firstProductPage: 2 }],
      savedProductPage: null,
    });

    for (const supplierId of [emptyId, unavailableId]) {
      expect(await readMemberSupplierCatalog({ ...params, supplierId }, { fetcher })).toEqual({
        kind: 'empty',
      });
    }

    expect(
      await readMemberSupplierCatalog(
        { ...params, supplierPage: 2, supplierId: openId },
        { fetcher },
      ),
    ).toMatchObject({
      kind: 'products',
      products: [],
      firstProductPage: 2,
    });
  } finally {
    if (oldKey === undefined) {
      delete process.env.SELLBRIDGE_DEV_API_KEY;
    } else {
      process.env.SELLBRIDGE_DEV_API_KEY = oldKey;
    }
  }
});

test('shows photos only for approved products of the current supplier across catalog pages', async () => {
  const oldKey = process.env.SELLBRIDGE_DEV_API_KEY;
  process.env.SELLBRIDGE_DEV_API_KEY = 'sb_dev_test';
  const organizationId = 'org_supplier';
  const noPhotoId = '026d2f5f-4d6b-4e2d-8d8c-c525657ecd9d';
  const firstPhoto = 'https://images.example.com/first.jpg';
  const detailPhoto = 'https://images.example.com/detail.jpg';
  const pagination = { page: 2, pageSize: 20, total: 40, totalPages: 2 };
  const catalogPath = `/api/dev/v1/organizations/${organizationId}/catalog/products`;
  let photoStatus = 200;
  const fetcher = mock(async (input: string) => {
    const { pathname, searchParams } = new URL(input);

    if (pathname === '/api/dev/v1/suppliers') {
      return Response.json({ data: [{ ...publicSupplier, organizationId }], pagination });
    }

    if (pathname === `/api/dev/v1/suppliers/${openId}/products`) {
      return Response.json({
        data: [
          publicProduct,
          { ...publicProduct, id: privateId },
          { ...publicProduct, id: noPhotoId },
          { ...publicProduct, id: testId, reviewStatus: 'pending' },
        ],
        pagination,
      });
    }

    if (pathname === catalogPath) {
      expect(searchParams.toString()).toBe(`supplierId=${openId}&page=2&pageSize=20&sort=title`);
      return Response.json(
        {
          data: [
            catalogPhoto(openId, openId, ['javascript:alert(1)', firstPhoto, detailPhoto]),
            catalogPhoto(privateId, privateId, [firstPhoto]),
            catalogPhoto(noPhotoId, openId, ['http://images.example.com/photo.jpg']),
            catalogPhoto(testId, openId, [firstPhoto]),
          ],
        },
        { status: photoStatus },
      );
    }

    expect(pathname).toBe(`${catalogPath}/${privateId}`);
    return Response.json({ data: catalogPhoto(privateId, openId, [detailPhoto]) });
  });

  try {
    const params = { supplierPage: 1, productPage: 2, supplierId: openId };
    const catalog = await readMemberSupplierCatalog(
      { ...params, includePhotos: true },
      { fetcher },
    );
    expect(catalog).toMatchObject({
      kind: 'products',
      products: [
        { id: openId, imageUrl: firstPhoto },
        { id: privateId, imageUrl: detailPhoto },
        { id: noPhotoId, imageUrl: undefined },
      ],
    });
    expect(fetcher).toHaveBeenCalledTimes(4);

    photoStatus = 403;
    const withoutPhotoAccess = await readMemberSupplierCatalog(
      { ...params, includePhotos: true },
      { fetcher },
    );
    expect(withoutPhotoAccess).toMatchObject({
      kind: 'products',
      products: [openId, privateId, noPhotoId].map((id) => ({ id, imageUrl: undefined })),
    });
    expect(fetcher).toHaveBeenCalledTimes(7);

    await readMemberSupplierCatalog(params, { fetcher });
    expect(fetcher).toHaveBeenCalledTimes(9);
  } finally {
    if (oldKey === undefined) {
      delete process.env.SELLBRIDGE_DEV_API_KEY;
    } else {
      process.env.SELLBRIDGE_DEV_API_KEY = oldKey;
    }
  }
});

test('does not spend the shared quota scanning suppliers full of drafts', async () => {
  const oldKey = process.env.SELLBRIDGE_DEV_API_KEY;
  process.env.SELLBRIDGE_DEV_API_KEY = 'sb_dev_test';
  const draftsOnlyId = privateId;
  const draftsPagination = { pageSize: 20, total: 5786, totalPages: 290 };
  const fetcher = mock(async (input: string) => {
    const { pathname, searchParams } = new URL(input);
    const page = Number(searchParams.get('page'));

    if (pathname === '/api/dev/v1/suppliers') {
      return Response.json({
        data: [publicSupplier, { ...publicSupplier, id: draftsOnlyId }],
        pagination: { page, pageSize: 20, total: 2, totalPages: 1 },
      });
    }

    if (pathname.endsWith('/choices')) {
      return choicesPage(pathname.includes(openId) ? 1 : 0);
    }

    // Aprovado só lá no fim da lista: a busca desiste no teto em vez de ler as 290 páginas.
    return Response.json({
      data: [{ ...publicProduct, active: false, reviewStatus: 'draft' }],
      pagination: { ...draftsPagination, page },
    });
  });

  try {
    const directory = await readMemberSupplierCatalog(
      { supplierPage: 1, productPage: 1, supplierId: undefined },
      { fetcher },
    );
    expect(directory).toMatchObject({ kind: 'directory', suppliers: [] });

    const productCalls = fetcher.mock.calls.filter(([url]) => url.includes('/products'));
    expect(productCalls.every(([url]) => url.includes(openId))).toBe(true);
    expect(productCalls).toHaveLength(5);
    expect(fetcher).toHaveBeenCalledTimes(8);
  } finally {
    if (oldKey === undefined) {
      delete process.env.SELLBRIDGE_DEV_API_KEY;
    } else {
      process.env.SELLBRIDGE_DEV_API_KEY = oldKey;
    }
  }
});
