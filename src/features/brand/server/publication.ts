import sharp from 'sharp';
import {
  and,
  asc,
  eq,
  gt,
  isNotNull,
  isNull,
  notExists,
  inArray,
  sql,
  or,
  exists,
} from 'drizzle-orm';
import { db } from '@/server/db';
import {
  storeBrand,
  shopeeConnections,
  storeAutomationJobs,
  user,
  studentProducts,
} from '@/server/db/schema';
import { readStorageObject } from '@/server/storage/read-object';
import { isStoreLogoKey } from '../logo-key';
import { STORED_LOGO_MAX_BYTES } from '../logo-studio/server/logo-images';
import { canUseShopee, shopeeApplicationId } from '@/features/shopee/authorization';
import { getShopeeConfiguration } from '@/features/shopee/server/client';
import {
  currentShopeeMember,
  guardShopeeWrites,
  readShopeeAccess,
} from '@/features/shopee/server/connection';
import { uploadShopeeMedia } from '@/features/shopee/server/resources';
import { assistantAccount, assertAssistantAccess } from '@/features/assistant/server/metrics';
import {
  queueStoreChange,
  reconcileStoreChange,
  reusableBrandJob,
} from '@/features/assistant/server/store-changes';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { brandPublicationEnabled } from './publication-settings';
import { brandFingerprint } from './fingerprint';
import { nextScanCursor } from '../scan-cursor';

/** Only a confirmed, unchanged snapshot can reach the remote write queue. */
export async function queueApprovedBrand(
  userId: string,
  fetcher: typeof fetch = fetch,
  readLogo: (key: string) => Promise<Uint8Array | null> = (key) =>
    readStorageObject(key, STORED_LOGO_MAX_BYTES),
  sessionId?: string,
) {
  if (!brandPublicationEnabled()) throw new Error('Envio da marca indisponível.');
  const [brand] = await db.select().from(storeBrand).where(eq(storeBrand.userId, userId));
  if (
    !brand?.completedAt ||
    !brand.name ||
    !brand.description ||
    !isStoreLogoKey(userId, brand.logoImage) ||
    brand.publicationFingerprint !== brandFingerprint(brand)
  )
    throw new Error('Confirme a marca atual.');
  const config = await assertAssistantAccess(userId, 'loja-pronta');
  const applicationId = shopeeApplicationId(config);
  const access = await readShopeeAccess(userId, config, fetcher);
  const [existing] = await db
    .select({ id: storeAutomationJobs.id })
    .from(storeAutomationJobs)
    .where(
      and(
        eq(storeAutomationJobs.userId, userId),
        eq(storeAutomationJobs.kind, 'brand'),
        eq(storeAutomationJobs.shopId, String(access.shopId)),
        eq(storeAutomationJobs.applicationId, applicationId),
        eq(storeAutomationJobs.sourceFingerprint, brand.publicationFingerprint),
        reusableBrandJob(access.authorizationId),
      ),
    );
  if (existing) return existing.id;
  const logo = await readLogo(brand.logoImage);
  if (!logo) throw new Error('Logo indisponível.');
  const image = sharp(logo, { limitInputPixels: 40_000_000, failOn: 'warning' });
  const metadata = await image.metadata();
  if (metadata.format !== 'png' || (metadata.pages ?? 1) !== 1) {
    throw new Error('Invalid brand logo format');
  }

  const bytes = await image
    .rotate()
    .resize(512, 512, { fit: 'contain', background: '#ffffff' })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 90 })
    .toBuffer();
  const uploaded = await uploadShopeeMedia(
    config,
    access,
    bytes,
    guardShopeeWrites(userId, config, access, fetcher, (connection) =>
      connection.transaction(async (tx) => {
        const account =
          sessionId === undefined
            ? (
                await assistantAccount(tx, userId, 'loja-pronta', sql`clock_timestamp()`).for(
                  'share',
                )
              )[0]
            : await currentShopeeMember(tx, { userId, sessionId }, 'loja-pronta');
        if (!brandPublicationEnabled() || !account || !canUseShopee(config, userId, account.role)) {
          return false;
        }

        const [current] = await tx.select().from(storeBrand).where(eq(storeBrand.userId, userId));
        return Boolean(
          current?.completedAt &&
          current.publicationFingerprint === brand.publicationFingerprint &&
          brandFingerprint(current) === brand.publicationFingerprint,
        );
      }),
    ),
  );
  if (!uploaded.url) throw new Error('Imagem não confirmada pela Shopee.');
  return queueStoreChange(
    userId,
    'brand',
    {
      shop_name: brand.name,
      description: brand.description,
      shop_logo: uploaded.url,
    },
    brand.publicationFingerprint,
    { applicationId, shopId: access.shopId, authorizationId: access.authorizationId },
    sessionId,
  );
}

/** Maximum records processed per queue scan. */
const BRAND_SCAN_SIZE = 50;

/** Keep failing records from starving later pages. Restarting resumes at the beginning. */
const scanCursor = { uncertain: '', candidates: '' };

/** Provider errors may contain credentials, so log only operation metadata. */
function reportBrandQueueFailure(stage: 'reconcile' | 'prepare', error: unknown) {
  const kind = error instanceof Error ? error.name : typeof error;
  console.error('[brand] Queue operation failed.', { stage, errorKind: kind });
}

/** Reconciliation also covers brands confirmed before a connection or while writes were disabled. */
export async function queueAutomaticBrands(
  fetcher: typeof fetch = fetch,
  readLogo?: (key: string) => Promise<Uint8Array | null>,
  shouldContinue: () => boolean = () => true,
) {
  const config = getShopeeConfiguration();
  if (
    !brandPublicationEnabled() ||
    !config ||
    config.SHOPEE_ENVIRONMENT !== 'live' ||
    config.SHOPEE_ENABLED !== 'true' ||
    !shouldContinue()
  )
    return 0;
  const uncertain = await db
    .select({ id: storeAutomationJobs.id, userId: storeAutomationJobs.userId })
    .from(storeAutomationJobs)
    .innerJoin(
      shopeeConnections,
      and(
        eq(shopeeConnections.userId, storeAutomationJobs.userId),
        eq(shopeeConnections.applicationId, storeAutomationJobs.applicationId),
        sql`${shopeeConnections.shopId}::text = ${storeAutomationJobs.shopId}`,
        isNull(shopeeConnections.revokedAt),
      ),
    )
    .where(
      and(
        eq(storeAutomationJobs.kind, 'brand'),
        eq(storeAutomationJobs.applicationId, shopeeApplicationId(config)),
        eq(storeAutomationJobs.status, 'unknown'),
        scanCursor.uncertain ? gt(storeAutomationJobs.id, scanCursor.uncertain) : undefined,
      ),
    )
    .orderBy(asc(storeAutomationJobs.id))
    .limit(BRAND_SCAN_SIZE);
  scanCursor.uncertain = nextScanCursor(
    uncertain.map((job) => job.id),
    BRAND_SCAN_SIZE,
  );
  for (const job of uncertain) {
    if (!shouldContinue()) {
      return 0;
    }

    try {
      await reconcileStoreChange(job.userId, job.id, fetcher, undefined, 'brand');
    } catch (error) {
      // Read-only reconciliation never resends a write; the next scan tries again.
      reportBrandQueueFailure('reconcile', error);
    }
  }
  if (!shouldContinue()) {
    return 0;
  }

  const pilot = config.SHOPEE_PILOT_USER_IDS.split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  const candidates = await db
    .select({ userId: storeBrand.userId })
    .from(storeBrand)
    .innerJoin(shopeeConnections, eq(shopeeConnections.userId, storeBrand.userId))
    .innerJoin(user, eq(user.id, storeBrand.userId))
    .where(
      and(
        scanCursor.candidates ? gt(storeBrand.userId, scanCursor.candidates) : undefined,
        pilot.length
          ? or(
              inArray(user.id, pilot),
              sql`${user.role} ~ '(^|,)[[:space:]]*admin[[:space:]]*(,|$)'`,
            )
          : undefined,
        exists(
          db
            .select({ userId: studentProducts.userId })
            .from(studentProducts)
            .where(
              and(
                eq(studentProducts.userId, storeBrand.userId),
                eq(studentProducts.product, 'loja-pronta'),
                effectiveProductAccess(),
              ),
            ),
        ),
        notExists(
          db
            .select({ id: storeAutomationJobs.id })
            .from(storeAutomationJobs)
            .where(
              and(
                eq(storeAutomationJobs.userId, storeBrand.userId),
                eq(storeAutomationJobs.applicationId, shopeeConnections.applicationId),
                sql`${storeAutomationJobs.shopId} = ${shopeeConnections.shopId}::text`,
                eq(storeAutomationJobs.kind, 'brand'),
                inArray(storeAutomationJobs.status, ['pending', 'running', 'unknown']),
              ),
            ),
        ),
        isNotNull(storeBrand.completedAt),
        isNotNull(storeBrand.publicationFingerprint),
        isNotNull(storeBrand.logoImage),
        isNotNull(storeBrand.name),
        isNotNull(storeBrand.description),
        isNull(shopeeConnections.revokedAt),
        eq(shopeeConnections.applicationId, shopeeApplicationId(config)),
        or(eq(user.banned, false), isNull(user.banned)),
        eq(user.mustChangePassword, false),
        notExists(
          db
            .select({ id: storeAutomationJobs.id })
            .from(storeAutomationJobs)
            .where(
              and(
                eq(storeAutomationJobs.userId, storeBrand.userId),
                eq(storeAutomationJobs.kind, 'brand'),
                eq(storeAutomationJobs.applicationId, shopeeConnections.applicationId),
                sql`${storeAutomationJobs.shopId} = ${shopeeConnections.shopId}::text`,
                eq(storeAutomationJobs.sourceFingerprint, storeBrand.publicationFingerprint),
                reusableBrandJob(shopeeConnections.authorizationId),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(storeBrand.userId))
    .limit(BRAND_SCAN_SIZE);
  scanCursor.candidates = nextScanCursor(
    candidates.map((candidate) => candidate.userId),
    BRAND_SCAN_SIZE,
  );
  let queued = 0;
  for (const candidate of candidates) {
    if (!shouldContinue()) {
      break;
    }

    // The queue checks access again immediately before preparation.
    try {
      await queueApprovedBrand(candidate.userId, fetcher, readLogo);
      queued++;
    } catch (error) {
      // A later scan can retry preparation. Uncertain profile writes are only reconciled.
      reportBrandQueueFailure('prepare', error);
    }
  }

  return queued;
}
