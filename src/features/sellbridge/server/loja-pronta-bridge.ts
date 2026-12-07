import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq, gt, isNull, lte, max, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/server/db';
import {
  hotmartProductMappings,
  hotmartPurchaseAccessRevocations,
  hotmartPurchases,
  session,
  user,
  verification,
} from '@/server/db/schema';
import { parseSellBridgeBridgeConfig, SELLBRIDGE_BRIDGE_SECRET_MIN_LENGTH } from '../bridge-config';

const CODE_PREFIX = 'sellbridge-loja-pronta:';
const CODE_LIFETIME_MS = 2 * 60_000;
export const sellBridgeStartPath = '/loja-pronta/sellbridge';
export const bridgeToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const bridgeSubject = z.string().min(1).max(128);

const bridgeWarnings = {
  short_secret: `SELLBRIDGE_BRIDGE_SECRET precisa de ${SELLBRIDGE_BRIDGE_SECRET_MIN_LENGTH} caracteres ou mais`,
  invalid_origin: 'SELLBRIDGE_BRIDGE_ORIGIN precisa ser só a origem https (sem caminho)',
};
const runtime = globalThis as typeof globalThis & { sellBridgeBridgeWarned?: boolean };

export function sellBridgeConnection() {
  const config = parseSellBridgeBridgeConfig(
    process.env.SELLBRIDGE_BRIDGE_SECRET,
    process.env.SELLBRIDGE_BRIDGE_ORIGIN,
  );

  if (!config.ok) {
    // Configuração errada desliga o benefício pra todas as alunas: avisa no log uma vez por
    // processo, sem mostrar o segredo.
    if (config.reason !== 'disabled' && !runtime.sellBridgeBridgeWarned) {
      runtime.sellBridgeBridgeWarned = true;
      console.error(`[sellbridge] ponte do benefício desligada: ${bridgeWarnings[config.reason]}`);
    }
    return null;
  }

  return { secret: config.secret, origin: config.origin };
}

function hash(value: string) {
  return createHash('sha256').update(value).digest('base64url');
}

export function isSellBridgeRequest(request: Request, secret: string) {
  const received = request.headers.get('authorization');
  return (
    received !== null &&
    timingSafeEqual(Buffer.from(hash(received)), Buffer.from(hash(`Bearer ${secret}`)))
  );
}

/** Longest active, non-revoked Loja Pronta purchase, independent of any manual course access. */
export async function findLojaProntaPurchase(userId: string, sessionId?: string) {
  const now = new Date();
  const liveSession = sessionId
    ? sql`exists (select 1 from ${session} where ${session.id} = ${sessionId}
        and ${session.userId} = ${user.id} and ${session.expiresAt} > ${now}
        and ${session.impersonatedBy} is null)`
    : undefined;
  const [purchase] = await db
    .select({ email: user.email, expiresAt: max(hotmartPurchases.expiresAt) })
    .from(user)
    .innerJoin(hotmartPurchases, eq(hotmartPurchases.userId, user.id))
    .innerJoin(
      hotmartProductMappings,
      and(
        eq(hotmartProductMappings.productUcode, hotmartPurchases.productUcode),
        eq(hotmartProductMappings.access, 'loja-pronta'),
      ),
    )
    .leftJoin(
      hotmartPurchaseAccessRevocations,
      and(
        eq(hotmartPurchaseAccessRevocations.transaction, hotmartPurchases.transaction),
        eq(hotmartPurchaseAccessRevocations.product, 'loja-pronta'),
      ),
    )
    .where(
      and(
        eq(user.id, userId),
        eq(user.role, 'user'),
        eq(user.banned, false),
        eq(user.mustChangePassword, false),
        eq(hotmartPurchases.active, true),
        lte(hotmartPurchases.purchasedAt, now),
        gt(hotmartPurchases.expiresAt, now),
        isNull(hotmartPurchaseAccessRevocations.transaction),
        liveSession,
      ),
    )
    .groupBy(user.email);

  if (!purchase?.expiresAt) {
    return null;
  }

  return { subject: userId, email: purchase.email, expiresAt: purchase.expiresAt.toISOString() };
}

export async function createSellBridgeCode(userId: string, sessionId: string, challenge: string) {
  const code = randomBytes(32).toString('base64url');
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .delete(verification)
      .where(
        and(sql`${verification.id} like ${`${CODE_PREFIX}%`}`, lte(verification.expiresAt, now)),
      );
    await tx.insert(verification).values({
      id: CODE_PREFIX + hash(code),
      identifier: CODE_PREFIX + challenge,
      value: JSON.stringify({ userId, sessionId }),
      expiresAt: new Date(now.getTime() + CODE_LIFETIME_MS),
    });
  });
  return code;
}

const codeOwner = z.object({ userId: bridgeSubject, sessionId: bridgeSubject });

export async function consumeSellBridgeCode(code: string, verifier: string) {
  const [record] = await db
    .delete(verification)
    .where(
      and(
        eq(verification.id, CODE_PREFIX + hash(code)),
        eq(verification.identifier, CODE_PREFIX + hash(verifier)),
        gt(verification.expiresAt, new Date()),
      ),
    )
    .returning({ value: verification.value });

  if (!record) {
    return null;
  }

  const owner = codeOwner.safeParse(JSON.parse(record.value));
  return owner.success ? findLojaProntaPurchase(owner.data.userId, owner.data.sessionId) : null;
}
