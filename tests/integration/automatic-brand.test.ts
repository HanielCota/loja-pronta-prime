import { afterAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { SHOPEE_STORE } from '@/config/onboarding';
import {
  confirmAutomaticBrand,
  processAutomaticBrands,
} from '@/features/brand/server/automatic-brand';
import { brandFingerprint } from '@/features/brand/server/fingerprint';
import type { CreateLogoResult } from '@/features/brand/logo-studio/server/generate';
import { db } from '@/server/db';
import {
  logoStudio,
  manualProductGrants,
  storeBrand,
  storeOnboarding,
  stores,
  user,
} from '@/server/db/schema';

const ids: string[] = [];
afterAll(async () => {
  for (const id of ids) await db.delete(user).where(eq(user.id, id));
  await db.$client.end();
});

const ANSWERS = { vendas: 'Nunca vendi', estilo: 'Delicado', sentimento: ['Acolhimento'] };

/** Uma aluna com a Loja Pronta e a conversa enviada, na fase `phase`. */
async function student(phase: number, answers: Record<string, unknown> = ANSWERS) {
  const id = randomUUID();
  ids.push(id);
  await db.insert(user).values({ id, name: 'Ana Souza', email: `${id}@example.invalid` });
  await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta' });
  await db.insert(stores).values({ userId: id, phase });
  await db
    .insert(storeOnboarding)
    .values({ userId: id, answers, whatsapp: '11987654321', completedAt: new Date() });
  return id;
}

async function brandOf(id: string) {
  const [brand] = await db.select().from(storeBrand).where(eq(storeBrand.userId, id));
  const [store] = await db.select().from(stores).where(eq(stores.userId, id));
  return { brand: brand!, phase: store!.phase };
}

/** Quem desenha nos testes: nunca chama a IA, só registra pra quem foi. */
function fakeDrawer(result: (userId: string) => CreateLogoResult) {
  const calls: string[] = [];
  const draw = async (userId: string) => {
    calls.push(userId);
    return result(userId);
  };
  return { calls, draw };
}

test('sending the conversation confirms a complete brand and moves to the Shopee phase', async () => {
  const id = await student(2);
  await db.transaction((tx) => confirmAutomaticBrand(tx, id, ANSWERS, 'Ana Souza'));
  const { brand, phase } = await brandOf(id);
  expect(brand.name).toBe('Loja da Ana');
  expect(brand.description).toContain('Loja da Ana');
  expect(brand.completedAt).toBeInstanceOf(Date);
  expect(brand.logoImage).toBeNull();
  expect(brand.publicationFingerprint).toBe(brandFingerprint(brand));
  expect(phase).toBe(3);
});

test('a Shopee seller keeps her store name and goes straight to the connection', async () => {
  const answers = { ...ANSWERS, vendas: SHOPEE_STORE, nome: 'Bazar da Lu' };
  const id = await student(1, answers);
  await db.transaction((tx) => confirmAutomaticBrand(tx, id, answers, 'Ana Souza'));
  const { brand, phase } = await brandOf(id);
  expect(brand.name).toBe('Bazar da Lu');
  expect(phase).toBe(4);
});

test('choices saved before the automatic brand stay, and a later phase never goes back', async () => {
  const id = await student(5);
  await db.insert(storeBrand).values({ userId: id, name: 'Patinhas', description: 'Meu texto.' });
  await db.transaction((tx) => confirmAutomaticBrand(tx, id, ANSWERS, 'Ana Souza'));
  const { brand, phase } = await brandOf(id);
  expect(brand.name).toBe('Patinhas');
  expect(brand.description).toBe('Meu texto.');
  expect(phase).toBe(5);
});

test('the worker confirms half-made brands and uses a logo already in the studio', async () => {
  // A marca pela metade, de quando ela escolhia tudo; o limite de criações já acabou.
  const pending = await student(2);
  await db.insert(storeBrand).values({ userId: pending, name: 'Patinhas' });
  await db.insert(logoStudio).values({ userId: pending, generations: 4 });
  // Marca confirmada sem logo, com um logo criado antes e não escolhido.
  const withStudioLogo = await student(3);
  await db.transaction((tx) => confirmAutomaticBrand(tx, withStudioLogo, ANSWERS, 'Ana Souza'));
  const key = `logos/${withStudioLogo}/studio-logo-0001.png`;
  await db.insert(logoStudio).values({ userId: withStudioLogo, logos: [{ key }] });

  const drawer = fakeDrawer(() => ({ ok: false, reason: 'failed' }));
  await processAutomaticBrands(() => true, drawer.draw);

  const half = await brandOf(pending);
  expect(half.brand.name).toBe('Patinhas');
  expect(half.brand.completedAt).toBeInstanceOf(Date);
  expect(half.phase).toBe(3);
  // Sem criação sobrando, o worker não tenta desenhar.
  expect(drawer.calls).not.toContain(pending);

  const ready = await brandOf(withStudioLogo);
  expect(ready.brand.logoImage).toBe(key);
  expect(ready.brand.publicationFingerprint).toBe(brandFingerprint(ready.brand));
  expect(drawer.calls).not.toContain(withStudioLogo);
});

test('the worker draws the missing logo once and waits after a failure', async () => {
  const id = await student(3);
  await db.transaction((tx) => confirmAutomaticBrand(tx, id, ANSWERS, 'Ana Souza'));

  const failing = fakeDrawer(() => ({ ok: false, reason: 'failed' }));
  await processAutomaticBrands(() => true, failing.draw);
  await processAutomaticBrands(() => true, failing.draw);
  // A falha espera antes de tentar de novo: uma tentativa só nas duas passadas.
  expect(failing.calls.filter((call) => call === id)).toHaveLength(1);
  expect((await brandOf(id)).brand.logoImage).toBeNull();
});

test('a drawn logo goes into the confirmed brand', async () => {
  const id = await student(3);
  await db.transaction((tx) => confirmAutomaticBrand(tx, id, ANSWERS, 'Ana Souza'));
  const key = `logos/${id}/drawn-logo-0001.png`;
  const drawer = fakeDrawer((userId) =>
    userId === id ? { ok: true, key } : { ok: false, reason: 'unavailable' },
  );
  await processAutomaticBrands(() => true, drawer.draw);
  const { brand } = await brandOf(id);
  expect(brand.logoImage).toBe(key);
  expect(brand.publicationFingerprint).toBe(brandFingerprint(brand));
});
