import { afterAll, expect, mock, test } from 'bun:test';
import JSZip from 'jszip';
import { and, eq } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  assistedDeliveries,
  manualProductGrants,
  session,
  staffAuditLog,
  storeBrand,
  stores,
  studentProducts,
  supplierCatalog,
  user,
} from '@/server/db/schema';
import { brandFingerprint } from '@/features/brand/server/fingerprint';
import { deliveryApprovalFingerprint } from '@/features/loja-pronta/assisted-delivery';
import { decryptMemberPassword } from '@/features/loja-pronta/server/member-secret';

const zip = new JSZip();
zip.file('xl/workbook.xml', '<workbook/>');
zip.file(
  'xl/worksheets/sheet1.xml',
  '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="2"><c r="A2" t="inlineStr"><is><t>SKU</t></is></c></row></sheetData></worksheet>',
);
const template = new Uint8Array(await zip.generateAsync({ type: 'uint8array' }));
const logoBytes = Buffer.from('png fixture');
const stream = mock(async (key: string) => ({
  ...(key.startsWith('shopee-templates/')
    ? { body: new Response(template).body!, length: template.length }
    : { body: new Response(logoBytes).body!, length: logoBytes.length }),
  contentType: 'image/png',
  contentRange: undefined,
}));
mock.module('@/server/storage', () => ({ storage: () => ({ get: async () => template, stream }) }));
const {
  assistedDeliveryReview,
  cancelAssistedDelivery,
  claimAssistedDelivery,
  confirmAssistedItems,
  deliveryReconciliationFingerprint,
  ownAssistedDelivery,
  requestAssistedDelivery,
  revealDeliveryAccess,
} = await import('@/features/loja-pronta/server/assisted-delivery');

const supplierId = 'access-test-supplier';
const studentId = 'assisted-access-student';
const operatorId = 'assisted-access-operator';
const actor = { userId: operatorId, sessionId: 'assisted-access-operator-session' };
const other = { userId: 'assisted-access-other', sessionId: 'assisted-access-other-session' };
const shopId = '987654';
mock.module('@/features/staff/server/staff-guard', () => ({
  readStaffSession: async () => ({ user: { id: operatorId }, session: { id: actor.sessionId } }),
}));
const { GET: download } = await import('@/app/(admin)/admin/entregas/[id]/arquivo/route');

afterAll(async () => {
  await db.delete(supplierCatalog).where(eq(supplierCatalog.supplierId, supplierId));
  await db.delete(staffAuditLog).where(eq(staffAuditLog.actorId, actor.userId));
  for (const id of [studentId, operatorId, other.userId]) {
    await db.delete(user).where(eq(user.id, id));
  }
  await db.$client.end();
});

test('the first request keeps the member access encrypted until the delivery ends', async () => {
  Object.assign(process.env, {
    SHOPEE_ASSISTED_DELIVERY_ENABLED: 'true',
    SHOPEE_PUBLICATION_ENABLED: 'false',
    SHOPEE_BRAND_PUBLICATION_ENABLED: 'false',
    SHOPEE_ASSISTED_PILOT_USER_ID: studentId,
    SHOPEE_ASSISTED_PILOT_SHOP_URL: `https://shopee.com.br/shop/${shopId}`,
    SHOPEE_ASSISTED_TEMPLATE_KEY: 'shopee-templates/access-test.xlsx',
    SHOPEE_ASSISTED_SUPPLIER_ID: supplierId,
    SHOPEE_ASSISTED_TEMPLATE_LAYOUT: JSON.stringify({
      worksheet: 'xl/worksheets/sheet1.xml',
      firstRow: 3,
      anchor: { cell: 'A2', text: 'SKU' },
      columns: {
        sku: 'A',
        title: 'B',
        description: 'C',
        category: 'D',
        price: 'E',
        stock: 'F',
        weight: 'G',
        length: 'H',
        width: 'I',
        height: 'J',
        images: ['K'],
      },
    }),
  });
  await db.insert(user).values(
    [studentId, operatorId, other.userId].map((id) => ({
      id,
      name: id,
      email: `${id}@example.invalid`,
      role: id === studentId ? 'user' : 'support_agent',
      mustChangePassword: false,
    })),
  );
  await db.insert(session).values(
    [actor, other].map(({ userId, sessionId }) => ({
      id: sessionId,
      token: sessionId,
      userId,
      expiresAt: new Date(Date.now() + 600_000),
    })),
  );
  await db.insert(studentProducts).values({ userId: studentId, product: 'loja-pronta' });
  await db.insert(manualProductGrants).values({ userId: studentId, product: 'loja-pronta' });
  await db.insert(stores).values({ userId: studentId, phase: 4 });
  const brand = {
    name: 'Acesso',
    description: 'Descrição',
    logoImage: `logos/${studentId}/logo.png`,
  };
  await db.insert(storeBrand).values({
    userId: studentId,
    ...brand,
    completedAt: new Date(),
    publicationFingerprint: brandFingerprint(brand),
  });
  const now = new Date();
  const products = Array.from({ length: 5 }, (_, index) => ({
    supplierId,
    sku: `access-${index}`,
    title: 'Sample product',
    description: 'Product description',
    images: ['https://example.invalid/photo.jpg'],
    costCents: 1000,
    priceCents: 2190,
    stock: 3,
    weightGrams: 500,
    dimensionsCm: { length: 10, width: 20, height: 5 },
    updatedAt: now.toISOString(),
    marketplace: { categoryId: 100, brandId: 0, attributes: [] },
    variants: [],
  }));
  await db
    .insert(supplierCatalog)
    .values(products.map((product) => ({ supplierId, sku: product.sku, product, updatedAt: now })));

  const review = await assistedDeliveryReview(studentId);
  const approval = deliveryApprovalFingerprint(review.brand!.fingerprint, review.offers);
  // Sem o acesso de membro, o primeiro pedido não entra na fila.
  expect(await requestAssistedDelivery(studentId, shopId, approval)).toBe(false);
  const access = { login: 'minhaloja:entrega', password: 'Senha@123' };
  const firstProduct = products[0]!;
  const updateOffer = (priceCents: number) =>
    db
      .update(supplierCatalog)
      .set({ product: { ...firstProduct, priceCents } })
      .where(
        and(eq(supplierCatalog.supplierId, supplierId), eq(supplierCatalog.sku, firstProduct.sku)),
      );
  stream.mockImplementationOnce(async () => {
    await updateOffer(3000);
    return {
      body: new Response(template).body!,
      length: template.length,
      contentType: 'image/png',
      contentRange: undefined,
    };
  });
  expect(await requestAssistedDelivery(studentId, shopId, approval, access)).toBe(false);
  expect(await ownAssistedDelivery(studentId)).toBeNull();
  await updateOffer(firstProduct.priceCents);
  expect(await requestAssistedDelivery(studentId, shopId, approval, access)).toBe(true);

  const saved = (await ownAssistedDelivery(studentId))!;
  expect(saved).not.toHaveProperty('memberLogin');
  expect(saved).not.toHaveProperty('memberPassword');
  const [encrypted] = await db
    .select({ password: assistedDeliveries.memberPassword })
    .from(assistedDeliveries)
    .where(eq(assistedDeliveries.id, saved.id));
  expect(encrypted?.password).not.toContain(access.password);
  expect(() => decryptMemberPassword(encrypted!.password!, studentId, '111')).toThrow();
  expect(() => decryptMemberPassword(`${encrypted!.password!}.extra`, studentId, shopId)).toThrow();
  expect(
    await revealDeliveryAccess(saved.id, actor, deliveryReconciliationFingerprint(saved)),
  ).toBeNull();

  expect(await cancelAssistedDelivery(studentId, '995d63eb-163b-4d68-9cde-792c0001b0ac')).toBe(
    'changed',
  );
  expect(await cancelAssistedDelivery(studentId, saved.id)).toBe('canceled');
  expect(await ownAssistedDelivery(studentId)).toBeNull();
  expect(await requestAssistedDelivery(studentId, shopId, approval, access)).toBe(true);
  const requestedAgain = (await ownAssistedDelivery(studentId))!;
  const { id } = requestedAgain;
  expect(await cancelAssistedDelivery(studentId, saved.id)).toBe('changed');

  stream.mockImplementationOnce(async () => {
    await db.delete(session).where(eq(session.id, actor.sessionId));
    return {
      body: new Response(logoBytes).body!,
      length: logoBytes.length,
      contentType: 'image/png',
      contentRange: undefined,
    };
  });
  expect(await claimAssistedDelivery(id, actor)).toBe(false);
  await db.insert(session).values({
    id: actor.sessionId,
    token: actor.sessionId,
    userId: actor.userId,
    expiresAt: new Date(Date.now() + 600_000),
  });
  expect(await claimAssistedDelivery(id, actor)).toBe(true);
  expect(await cancelAssistedDelivery(studentId, id)).toBe('started');
  const active = (await ownAssistedDelivery(studentId))!;
  const revision = deliveryReconciliationFingerprint(active);
  expect(await revealDeliveryAccess(id, other, revision)).toBeNull();
  expect(
    await revealDeliveryAccess(id, actor, deliveryReconciliationFingerprint(requestedAgain)),
  ).toBeNull();
  expect(await revealDeliveryAccess(id, actor, revision)).toEqual(access);
  const audit = await db
    .select()
    .from(staffAuditLog)
    .where(eq(staffAuditLog.actorId, actor.userId));
  expect(audit).toHaveLength(1);
  expect(audit[0]).toMatchObject({
    area: 'delivery',
    action: 'member-access-revealed',
    targetId: id,
  });
  expect(JSON.stringify(audit)).not.toContain(access.password);
  stream.mockClear();
  const logo = () =>
    download(new Request('http://localhost/arquivo?tipo=logo'), {
      params: Promise.resolve({ id }),
    });
  const attachment = await logo();
  expect(attachment.status).toBe(200);
  expect(attachment.headers.get('content-disposition')).toBe(
    `attachment; filename="logo-${shopId}.png"`,
  );
  expect(attachment.headers.get('cache-control')).toBe('private, no-store');
  expect(await attachment.text()).toBe('png fixture');
  await db.update(user).set({ role: 'user' }).where(eq(user.id, actor.userId));
  expect(await revealDeliveryAccess(id, actor, revision)).toBeNull();
  expect((await logo()).status).toBe(404);
  expect(await confirmAssistedItems(id, actor, revision, ['11'], false)).toBe(false);
  await db.update(user).set({ role: 'support_agent' }).where(eq(user.id, actor.userId));
  const workbook = () =>
    download(new Request('http://localhost/arquivo'), {
      params: Promise.resolve({ id }),
    });
  const sheet = await workbook();
  expect(sheet.status).toBe(200);
  expect((await JSZip.loadAsync(await sheet.arrayBuffer())).file('xl/workbook.xml')).not.toBeNull();

  const { assignmentId } = (await ownAssistedDelivery(studentId))!;
  stream.mockImplementationOnce(async () => {
    await db
      .update(assistedDeliveries)
      .set({ assignmentId: null })
      .where(eq(assistedDeliveries.id, id));
    return {
      body: new Response(template).body!,
      length: template.length,
      contentType: 'image/png',
      contentRange: undefined,
    };
  });
  expect((await workbook()).status).toBe(404);
  await db.update(assistedDeliveries).set({ assignmentId }).where(eq(assistedDeliveries.id, id));
  stream.mockClear();
  const claimed = (await ownAssistedDelivery(studentId))!;
  expect(
    await confirmAssistedItems(
      id,
      actor,
      deliveryReconciliationFingerprint(claimed),
      ['11', '22', '33', '44', '55'],
      true,
    ),
  ).toBe(true);
  const done = (await ownAssistedDelivery(studentId))!;
  expect(done.completedAt).toBeInstanceOf(Date);
  const [cleared] = await db
    .select({ password: assistedDeliveries.memberPassword })
    .from(assistedDeliveries)
    .where(eq(assistedDeliveries.id, id));
  expect(cleared?.password).toBeNull();
  expect(await revealDeliveryAccess(id, actor, revision)).toBeNull();
  expect((await logo()).status).toBe(404);
  expect(stream).not.toHaveBeenCalled();
});
