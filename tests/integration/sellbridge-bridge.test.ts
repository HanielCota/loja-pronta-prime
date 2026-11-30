import { afterAll, expect, test } from 'bun:test';
import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  consumeSellBridgeCode,
  createSellBridgeCode,
  findLojaProntaPurchase,
} from '@/features/sellbridge/server/loja-pronta-bridge';
import { db } from '@/server/db';
import {
  hotmartProductMappings,
  hotmartPurchaseAccessRevocations,
  hotmartPurchases,
  manualProductGrants,
  session,
  user,
} from '@/server/db/schema';

afterAll(async () => {
  await db.$client.end();
});

test('only a live purchase and its own session can authorize a one-time SellBridge entry', async () => {
  const id = 'sellbridge-bridge-buyer';
  const email = 'bridge-buyer@example.invalid';
  const productUcode = 'SELLBRIDGE-BRIDGE-PREVIEW';
  const sessionId = 'sellbridge-bridge-session';
  const now = Date.now();
  const expiresAt = new Date(now + 86_400_000);
  await db
    .insert(user)
    .values({ id, name: 'Bridge Buyer', email, role: 'user', mustChangePassword: false });
  await db.insert(manualProductGrants).values({ userId: id, product: 'loja-pronta', expiresAt });
  expect(await findLojaProntaPurchase(id)).toBeNull();

  await db.insert(hotmartProductMappings).values({ productUcode, access: 'loja-pronta' });
  const purchase = {
    buyerEmail: email,
    productUcode,
    userId: id,
    purchasedAt: new Date(now - 86_400_000),
    active: true,
    lastEventAt: new Date(now),
  };
  await db.insert(hotmartPurchases).values([
    { ...purchase, transaction: 'BRIDGE-SHORT', expiresAt: new Date(now + 60_000) },
    { ...purchase, transaction: 'BRIDGE-LONG', expiresAt },
  ]);
  await db.insert(session).values({
    id: sessionId,
    token: 'bridge-buyer-session-token',
    userId: id,
    updatedAt: new Date(now),
    expiresAt,
  });

  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const code = await createSellBridgeCode(id, sessionId, challenge);
  expect(await consumeSellBridgeCode(code, randomBytes(32).toString('base64url'))).toBeNull();
  expect(await consumeSellBridgeCode(code, verifier)).toEqual({
    subject: id,
    email,
    expiresAt: expiresAt.toISOString(),
  });
  expect(await consumeSellBridgeCode(code, verifier)).toBeNull();

  const closedSessionCode = await createSellBridgeCode(id, sessionId, challenge);
  await db.delete(session).where(eq(session.id, sessionId));
  expect(await consumeSellBridgeCode(closedSessionCode, verifier)).toBeNull();

  await db
    .insert(hotmartPurchaseAccessRevocations)
    .values({ transaction: 'BRIDGE-LONG', product: 'loja-pronta' });
  expect((await findLojaProntaPurchase(id))?.expiresAt).toBe(new Date(now + 60_000).toISOString());

  await db
    .update(hotmartPurchases)
    .set({ active: false })
    .where(eq(hotmartPurchases.transaction, 'BRIDGE-SHORT'));
  expect(await findLojaProntaPurchase(id)).toBeNull();
});
