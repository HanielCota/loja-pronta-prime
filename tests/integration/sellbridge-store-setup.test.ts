import { afterAll, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { db } from '@/server/db';
import { user } from '@/server/db/schema';

const logo = await sharp({
  create: { width: 32, height: 32, channels: 3, background: '#f5f5f7' },
})
  .png()
  .toBuffer();
mock.module('@/server/storage', () => ({ storage: () => ({ get: async () => logo }) }));

const { readSetupReceipt, sendStoreSetup } =
  await import('@/features/sellbridge/server/store-setup');
const subject = randomUUID();

afterAll(async () => {
  await db.delete(user).where(eq(user.id, subject));
  await db.$client.end();
});

test('sends the approved sources to the bridge and preserves the receipt for the same student', async () => {
  const setupId = randomUUID();
  const approvalToken = randomUUID();
  let requestBody: unknown;
  let requestKey: string | null = null;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      if (
        request.method === 'POST' &&
        new URL(request.url).pathname === '/api/dev/v1/store-setups'
      ) {
        requestBody = await request.json();
        requestKey = request.headers.get('idempotency-key');
        return Response.json(
          {
            data: {
              setupId,
              approvalUrl: new URL(`/aprovar-loja/${approvalToken}`, request.url).href,
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
            },
          },
          { status: 201 },
        );
      }
      if (new URL(request.url).pathname === `/api/dev/v1/store-setups/${setupId}`) {
        return Response.json({ data: { status: 'queued' } });
      }
      return new Response(null, { status: 404 });
    },
  });
  const previous = {
    SELLBRIDGE_DEV_API_KEY: process.env.SELLBRIDGE_DEV_API_KEY,
    SELLBRIDGE_BRIDGE_ORIGIN: process.env.SELLBRIDGE_BRIDGE_ORIGIN,
    SELLBRIDGE_BRIDGE_SECRET: process.env.SELLBRIDGE_BRIDGE_SECRET,
  };
  process.env.SELLBRIDGE_DEV_API_KEY = 'sb_dev_test-only';
  process.env.SELLBRIDGE_BRIDGE_ORIGIN = server.url.origin;
  process.env.SELLBRIDGE_BRIDGE_SECRET = 'local-bridge-secret-for-this-test-only';
  try {
    await db
      .insert(user)
      .values({ id: subject, name: 'Aluna de teste', email: `${subject}@example.invalid` });
    const products = Array.from({ length: 5 }, (_, index) => ({
      productId: randomUUID(),
      title: `Produto de teste ${index}`,
      description: 'Descrição revisada pela aluna.',
      priceCents: 12000,
    }));
    const supplierId = randomUUID();
    const name = 'Minha loja de teste';
    const description = 'Descrição confirmada para a loja.';
    const logoKey = 'logos/test/logo.png';
    const draft = {
      name,
      description,
      logoKey,
      products: [],
      selection: {
        userId: subject,
        area: 'loja-pronta' as const,
        supplierId,
        version: 2,
        products: [],
        supplierPage: 1,
      },
      brand: {
        name,
        description,
        logoImage: logoKey,
        logoStatus: 'ready' as const,
        publicationFingerprint: null,
        completedAt: new Date(),
        updatedAt: new Date(),
      },
    };
    const destination = await sendStoreSetup(subject, draft, products, randomUUID());
    expect(new URL(destination).searchParams.get('pedido')).toBe(approvalToken);
    expect(requestKey).toMatch(/^[0-9a-f]{64}$/);
    expect(requestBody).toMatchObject({
      subject,
      supplierId,
      products,
      profile: { name, description, logo: { mime: 'image/jpeg', base64: expect.any(String) } },
    });
    expect(await readSetupReceipt(subject)).toMatchObject({
      setupId,
      destination,
      status: 'queued',
      selectionVersion: 2,
    });
    expect(await readSetupReceipt(randomUUID())).toBeNull();
  } finally {
    await server.stop(true);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
