import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getBrand } from '@/features/brand/server/brand-store';
import { storage } from '@/server/storage';
import { db } from '@/server/db';
import { sellBridgeSetupReceipts } from '@/server/db/schema';
import {
  getSellBridgeMe,
  postSellBridgeStoreSetup,
  readSellBridge,
  sellBridgePageOptions,
} from './client';
import { sellBridgeConnection } from './loja-pronta-bridge';
import { readSupplierSelection } from './selection';
import { readGroupedSupplierSelections } from './suppliers';

const publishedPlan = z.object({
  data: z.object({
    setupId: z.uuid(),
    approvalUrl: z.url(),
    expiresAt: z.iso.datetime(),
  }),
});
const approvalPath = /^\/aprovar-loja\/([\da-f-]{36})$/i;
const progressSchema = z.object({
  data: z.object({
    status: z.enum(['awaiting_approval', 'expired', 'queued', 'completed', 'partial', 'failed']),
  }),
});

function throughBenefitBridge(origin: string, token: string) {
  const start = new URL('/api/auth/loja-pronta/start', origin);
  start.searchParams.set('pedido', token);
  return start.href;
}

export async function readSetupReceipt(userId: string) {
  const connection = sellBridgeConnection();
  if (!connection) return null;
  const [receipt] = await db
    .select()
    .from(sellBridgeSetupReceipts)
    .where(eq(sellBridgeSetupReceipts.userId, userId));
  if (!receipt) return null;
  const progress = await readSellBridge(
    `/store-setups/${receipt.setupId}`,
    progressSchema,
    undefined,
    {
      ...sellBridgePageOptions,
      origin: connection.origin,
    },
  ).catch(() => null);
  return {
    ...receipt,
    status: progress?.result.data.status,
    linkExpired: receipt.expiresAt.getTime() < Date.now(),
    destination: throughBenefitBridge(connection.origin, receipt.approvalToken),
  };
}

export async function canCreateStoreSetup() {
  const connection = sellBridgeConnection();
  if (!connection) return false;
  try {
    const { data } = await getSellBridgeMe({ ...sellBridgePageOptions, origin: connection.origin });
    return data.key.scopes.includes('store-setups:create');
  } catch {
    return false;
  }
}

export async function loadStoreSetup(userId: string) {
  const connection = sellBridgeConnection();
  if (!connection) return null;
  const [selection, brand] = await Promise.all([
    readSupplierSelection(userId, 'loja-pronta'),
    getBrand(userId),
  ]);
  if (
    selection?.products.length !== 5 ||
    !brand.completedAt ||
    !brand.name ||
    !brand.description ||
    !brand.logoImage
  ) {
    return null;
  }
  const ids = selection.products.map(({ id }) => id);
  const resolved = await readGroupedSupplierSelections(selection.supplierId, ids, {
    ...sellBridgePageOptions,
    origin: connection.origin,
  });
  const byId = new Map(resolved.selected.map(({ requestedId, product }) => [requestedId, product]));
  const products = ids.flatMap((id) => {
    const product = byId.get(id);
    return product ? [product] : [];
  });
  if (
    products.length !== 5 ||
    new Set(products.map(({ id }) => id)).size !== 5 ||
    (!resolved.groupedShopeePublicationEnabled &&
      products.some(({ hasVariations }) => hasVariations))
  ) {
    return null;
  }
  return {
    products,
    selection,
    brand,
    logoKey: brand.logoImage,
    name: brand.name,
    description: brand.description,
  };
}

async function prepareLogo(key: string) {
  const source = await storage().get(key);
  if (!source) throw new Error('Confirmed logo is missing');
  for (const width of [384, 256, 192]) {
    const jpeg = await sharp(source, { limitInputPixels: 4_194_304 })
      .rotate()
      .resize(width, width, { fit: 'contain', background: '#ffffff' })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 78 })
      .toBuffer();
    if (jpeg.length <= 24_576) return { mime: 'image/jpeg', base64: jpeg.toString('base64') };
  }
  throw new Error('Confirmed logo exceeds the transport limit');
}

export async function sendStoreSetup(
  subject: string,
  draft: NonNullable<Awaited<ReturnType<typeof loadStoreSetup>>>,
  products: { productId: string; title: string; description: string; priceCents: number }[],
  nonce: string,
) {
  const connection = sellBridgeConnection();
  if (!connection) throw new Error('SellBridge bridge is unavailable');
  const body = JSON.stringify({
    subject,
    supplierId: draft.selection.supplierId,
    products,
    profile: {
      name: draft.name,
      description: draft.description,
      logo: await prepareLogo(draft.logoKey),
    },
  });
  const requestKey = createHash('sha256').update(nonce).update(body).digest('hex');
  const { result } = await postSellBridgeStoreSetup(
    body,
    requestKey,
    publishedPlan,
    connection.origin,
  );
  const approval = new URL(result.data.approvalUrl);
  const token = z.uuid().safeParse(approvalPath.exec(approval.pathname)?.[1]);
  if (
    approval.origin !== connection.origin ||
    approval.username ||
    approval.password ||
    !token.success
  ) {
    throw new Error('SellBridge returned an invalid approval link');
  }
  const receipt = {
    setupId: result.data.setupId,
    approvalToken: token.data,
    selectionVersion: draft.selection.version,
    expiresAt: new Date(result.data.expiresAt),
  };
  await db
    .insert(sellBridgeSetupReceipts)
    .values({ userId: subject, ...receipt })
    .onConflictDoUpdate({
      target: sellBridgeSetupReceipts.userId,
      set: receipt,
    });
  return throughBenefitBridge(connection.origin, token.data);
}
