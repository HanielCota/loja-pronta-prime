import { afterAll, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  manualProductGrants,
  session,
  storeBannerKits,
  storeBrand,
  storeOnboarding,
  studentProducts,
  user,
} from '@/server/db/schema';

const userId = randomUUID();
const sessionId = randomUUID();
const readBannerImage = mock(async () => Buffer.from('png fixture'));
mock.module('@/features/auth/server/session', () => ({
  getActiveSession: async () => ({
    user: { id: userId, mustChangePassword: false },
    session: { id: sessionId },
  }),
  needsFirstPassword: () => false,
}));
mock.module('@/features/brand/banner-kit/server/images', () => ({
  readBannerImage,
  BannerQueueFullError: class BannerQueueFullError extends Error {},
}));

const { GET } = await import('@/app/(member)/loja-pronta/(painel)/marca/banners/[variant]/route');
const { saveBannerKit, approveBannerKit, readBannerKit } =
  await import('@/features/brand/banner-kit/server/kit');

afterAll(async () => {
  await db.delete(user).where(eq(user.id, userId));
  await db.$client.end();
});

test('the export rechecks the kit, brand and live access after rendering', async () => {
  await db.insert(user).values({
    id: userId,
    name: 'Fixture',
    email: `${userId}@example.invalid`,
    mustChangePassword: false,
  });
  await db.insert(session).values({
    id: sessionId,
    userId,
    token: randomUUID(),
    expiresAt: new Date(Date.now() + 60_000),
  });
  await db.insert(studentProducts).values({ userId, product: 'loja-pronta' });
  await db.insert(manualProductGrants).values({ userId, product: 'loja-pronta' });
  await db
    .insert(storeOnboarding)
    .values({ userId, whatsapp: '11987654321', completedAt: new Date() });
  const name = 'Minha loja';
  await db.insert(storeBrand).values({
    userId,
    name,
    description: 'Descrição',
    logoImage: `logos/${userId}/one.png`,
    completedAt: new Date(),
  });
  const draft = { title: 'Bem-vinda', subtitle: 'Conheça a loja', palette: 'violet' as const };
  expect(await saveBannerKit(userId, null, draft)).toBe(true);
  const { revision } = (await readBannerKit(userId))!;
  const download = () =>
    GET(new Request(`http://localhost/banner?v=${revision}&baixar=1`), {
      params: Promise.resolve({ variant: 'welcome.png' }),
    });

  expect((await download()).status).toBe(403);
  expect(readBannerImage).not.toHaveBeenCalled();
  expect(await approveBannerKit(userId, revision)).toBe(true);
  const png = await download();
  expect(png.status).toBe(200);
  expect(png.headers.get('cache-control')).toBe('private, no-store');
  expect(await png.text()).toBe('png fixture');

  readBannerImage.mockImplementationOnce(async () => {
    await db.update(storeBrand).set({ name: 'Outra loja' }).where(eq(storeBrand.userId, userId));
    return Buffer.from('old banner');
  });
  expect((await download()).status).toBe(409);
  await db.update(storeBrand).set({ name }).where(eq(storeBrand.userId, userId));
  readBannerImage.mockImplementationOnce(async () => {
    await db
      .update(storeBannerKits)
      .set({ approvedAt: null })
      .where(eq(storeBannerKits.userId, userId));
    return Buffer.from('old banner');
  });
  expect((await download()).status).toBe(403);
  expect(await approveBannerKit(userId, revision)).toBe(true);
  readBannerImage.mockImplementationOnce(async () => {
    await db.delete(manualProductGrants).where(eq(manualProductGrants.userId, userId));
    return Buffer.from('old banner');
  });
  expect((await download()).status).toBe(404);
  await db.insert(manualProductGrants).values({ userId, product: 'loja-pronta' });
  readBannerImage.mockImplementationOnce(async () => {
    await db.delete(session).where(eq(session.id, sessionId));
    return Buffer.from('old banner');
  });
  expect((await download()).status).toBe(404);
});
