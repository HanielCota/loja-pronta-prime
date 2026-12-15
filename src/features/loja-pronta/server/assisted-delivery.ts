import { isFeatureEnabled } from '@/config/feature-flags';
import { and, asc, eq, exists, gt, gte, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { getTableColumns } from 'drizzle-orm';
import type { SelectedFields } from 'drizzle-orm/pg-core';
import { hasAdminRole } from '@/lib/account-roles';
import { db } from '@/server/db';
import {
  assistedDeliveries,
  assistantPublicationBatches,
  shopeeConnections,
  storeBrand,
  stores,
  staffAuditLog,
  studentProducts,
  supplierCatalog,
  user,
} from '@/server/db/schema';
import { readStorageObject } from '@/server/storage/read-object';
import { isStoreLogoKey } from '@/features/brand/logo-key';
import { STORED_LOGO_MAX_BYTES } from '@/features/brand/logo-studio/server/logo-images';
import { brandFingerprint } from '@/features/brand/server/fingerprint';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import {
  deliveryApprovalFingerprint,
  INITIAL_DELIVERY_SIZE,
  parseAssistedDeliveryPilot,
  prepareDeliveryOffer,
  type DeliverySelection,
  type MemberAccess,
} from '../assisted-delivery';
import {
  fillDeliveryWorkbook,
  fitsDeliveryWorkbook,
  MAX_TEMPLATE_BYTES,
  parseDeliveryWorkbookLayout,
  type DeliveryWorkbookLayout,
} from '../delivery-workbook';
import { decryptMemberPassword, encryptMemberPassword } from './member-secret';
import type { DeliveryStatus } from '../next-step';
import { currentDeliveryStaff, type DeliveryStaff } from './delivery-staff';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Pick<typeof db, 'select'>;
type Delivery = Omit<typeof assistedDeliveries.$inferSelect, 'memberLogin' | 'memberPassword'>;
const deliveryColumns = (() => {
  const {
    memberLogin: _login,
    memberPassword: _password,
    ...columns
  } = getTableColumns(assistedDeliveries);
  return columns;
})();

export function deliveryReconciliationFingerprint(delivery: Delivery) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        delivery.id,
        delivery.shopId,
        delivery.brand.fingerprint,
        delivery.operatorId,
        delivery.assignmentId,
        delivery.selection.map(({ supplierId, sku, fingerprint }) => [
          supplierId,
          sku,
          fingerprint,
        ]),
        delivery.itemIds,
        delivery.offerReviewId,
      ]),
    )
    .digest('hex');
}

export function deliveryConfiguration() {
  const templateKey = process.env.SHOPEE_ASSISTED_TEMPLATE_KEY;
  const supplierId = process.env.SHOPEE_ASSISTED_SUPPLIER_ID;
  const layout = parseDeliveryWorkbookLayout(process.env.SHOPEE_ASSISTED_TEMPLATE_LAYOUT);
  if (
    !templateKey ||
    !/^shopee-templates\/[\w-]+\.xlsx$/.test(templateKey) ||
    !supplierId ||
    !/^[a-z0-9][a-z0-9-]{0,99}$/.test(supplierId) ||
    !layout
  )
    return null;
  return { templateKey, layout, supplierId };
}

export function newAssistedDeliveryPilot() {
  if (
    !isFeatureEnabled('SHOPEE_ASSISTED_DELIVERY_ENABLED') ||
    isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED') ||
    isFeatureEnabled('SHOPEE_BRAND_PUBLICATION_ENABLED')
  )
    return null;
  const config = deliveryConfiguration();
  const pilot = parseAssistedDeliveryPilot(
    process.env.SHOPEE_ASSISTED_PILOT_USER_ID,
    process.env.SHOPEE_ASSISTED_PILOT_SHOP_URL,
  );
  return config && pilot ? { ...config, ...pilot } : null;
}

function approvedBrand(brand: typeof storeBrand.$inferSelect | undefined) {
  if (
    !brand?.completedAt ||
    !brand.name ||
    !brand.description ||
    !isStoreLogoKey(brand.userId, brand.logoImage)
  ) {
    return null;
  }

  const fingerprint = brandFingerprint(brand);
  if (fingerprint !== brand.publicationFingerprint) return null;
  return {
    name: brand.name,
    description: brand.description,
    logoImage: brand.logoImage,
    fingerprint,
  };
}

async function currentBrand(userId: string, executor: Reader = db) {
  const [brand] = await executor.select().from(storeBrand).where(eq(storeBrand.userId, userId));
  return approvedBrand(brand);
}

export async function ownAssistedDelivery(userId: string, executor: Reader = db) {
  const [delivery] = await executor
    .select(deliveryColumns)
    .from(assistedDeliveries)
    .where(eq(assistedDeliveries.userId, userId));
  return delivery ?? null;
}

export async function getAssistedDeliveryStatus(
  userId: string,
  phase: number,
): Promise<DeliveryStatus | undefined> {
  if (phase < 4) {
    return undefined;
  }

  const delivery = await ownAssistedDelivery(userId);
  if (delivery?.completedAt) {
    return 'completed';
  }

  if (delivery?.offerReviewId) {
    return 'review';
  }

  if (delivery?.startedAt) {
    return 'started';
  }

  if (delivery) {
    return 'requested';
  }

  return phase === 4 && newAssistedDeliveryPilot()?.userId === userId ? 'available' : undefined;
}

function remainingSelection(delivery: Delivery) {
  return delivery.selection.filter((_, index) => !delivery.itemIds[index]);
}

async function deliverySuggestions(delivery?: Delivery) {
  const config = deliveryConfiguration();
  if (!config) return [];
  const now = new Date();
  const count = delivery ? remainingSelection(delivery).length : INITIAL_DELIVERY_SIZE;
  if (!count) return [];
  const published = new Set(
    delivery?.selection.flatMap(({ supplierId, sku }, index) =>
      delivery.itemIds[index] && supplierId === config.supplierId ? [sku] : [],
    ),
  );
  const cutoff = new Date(now.getTime() - 15 * 60_000);
  const offers = [];
  let cursor: string | undefined;
  do {
    const rows = await db
      .select({ sku: supplierCatalog.sku, product: supplierCatalog.product })
      .from(supplierCatalog)
      .where(
        and(
          eq(supplierCatalog.supplierId, config.supplierId),
          gte(supplierCatalog.updatedAt, cutoff),
          cursor ? gt(supplierCatalog.sku, cursor) : undefined,
        ),
      )
      .orderBy(asc(supplierCatalog.sku))
      .limit(100);
    for (const row of rows) {
      if (published.has(row.sku)) {
        continue;
      }

      const offer = prepareDeliveryOffer(row.product, now);
      if (
        offer &&
        offer.sku === row.sku &&
        offer.supplierId === config.supplierId &&
        fitsDeliveryWorkbook(offer, config.layout)
      ) {
        offers.push(offer);
      }

      if (offers.length === count) {
        return offers;
      }
    }
    cursor = rows.length === 100 ? rows.at(-1)?.sku : undefined;
  } while (cursor);

  return offers;
}

export async function assistedDeliveryReview(userId: string, delivery?: Delivery) {
  const [brand, offers] = await Promise.all([
    delivery ? delivery.brand : currentBrand(userId),
    deliverySuggestions(delivery),
  ]);
  return {
    brand,
    offers,
    count: delivery ? remainingSelection(delivery).length : INITIAL_DELIVERY_SIZE,
  };
}

async function lockDeliveryUser(tx: Transaction, userId: string) {
  // Share the publication lock so the same shop cannot start both initial paths.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`assistant-publication:${userId}`}))`,
  );
}

function entitledDeliveryAccount(
  userId: string | typeof assistedDeliveries.userId,
  executor: Reader,
) {
  return executor
    .select({ id: user.id })
    .from(user)
    .innerJoin(
      studentProducts,
      and(eq(studentProducts.userId, user.id), eq(studentProducts.product, 'loja-pronta')),
    )
    .where(and(eq(user.id, userId), eligibleCustomer));
}

export async function requestAssistedDelivery(
  userId: string,
  shopId: string,
  expected: string,
  access?: MemberAccess,
) {
  const pilot = newAssistedDeliveryPilot();
  const initial = pilot?.userId === userId && pilot.shopId === shopId;
  const pending = await ownAssistedDelivery(userId);
  const config = initial ? pilot : deliveryConfiguration();
  const review = pending?.offerReviewId && pending.shopId === shopId ? pending : undefined;
  if (!config || (!review && (!initial || !access || pending?.startedAt))) {
    return false;
  }

  const preview = await assistedDeliveryReview(userId, review);
  if (
    !preview.brand ||
    !preview.count ||
    preview.offers.length !== preview.count ||
    deliveryApprovalFingerprint(
      preview.brand.fingerprint,
      preview.offers,
      review?.offerReviewId ?? undefined,
    ) !== expected
  ) {
    return false;
  }

  const template = await readStorageObject(config.templateKey, MAX_TEMPLATE_BYTES);
  if (!template) {
    return false;
  }

  await fillDeliveryWorkbook(template, config.layout, preview.offers);
  return db.transaction(async (tx) => {
    await lockDeliveryUser(tx, userId);
    const [existing] = await tx
      .select(deliveryColumns)
      .from(assistedDeliveries)
      .where(eq(assistedDeliveries.userId, userId))
      .for('update');
    if (existing?.offerReviewId) {
      if (
        existing.shopId !== shopId ||
        existing.completedAt ||
        existing.operatorId ||
        !(await eligibleDelivery(existing.id, tx))
      )
        return false;
      if (
        !review ||
        deliveryReconciliationFingerprint(existing) !== deliveryReconciliationFingerprint(review)
      ) {
        return false;
      }

      const offers = await currentOffers(preview.offers, config.layout, tx);
      if (
        !offers ||
        offers.length !== remainingSelection(existing).length ||
        deliveryApprovalFingerprint(existing.brand.fingerprint, offers, existing.offerReviewId) !==
          expected
      )
        return false;
      const selection = offers.map(({ supplierId, sku, fingerprint }) => ({
        supplierId,
        sku,
        fingerprint,
      }));
      let next = 0;
      await tx
        .update(assistedDeliveries)
        .set({
          selection: existing.selection.map((item, index) =>
            existing.itemIds[index] ? item : selection[next++]!,
          ),
          offerReviewId: null,
        })
        .where(eq(assistedDeliveries.id, existing.id));
      return true;
    }
    if (!initial || !access || existing?.startedAt) {
      return false;
    }

    const [eligible] = await entitledDeliveryAccount(userId, tx);
    if (!eligible) {
      return false;
    }

    const [phase] = await tx
      .select({ phase: stores.phase })
      .from(stores)
      .where(eq(stores.userId, userId))
      .for('share');
    if (phase?.phase !== 4) {
      return false;
    }
    const [connectedShop] = await tx
      .select({ userId: shopeeConnections.userId })
      .from(shopeeConnections)
      .where(
        and(
          eq(shopeeConnections.shopId, Number(shopId)),
          ne(shopeeConnections.userId, userId),
          sql`${shopeeConnections.applicationId} not like 'sandbox:%'`,
          isNull(shopeeConnections.revokedAt),
        ),
      );
    if (connectedShop) return false;
    const [batch] = await tx
      .select({ id: assistantPublicationBatches.id })
      .from(assistantPublicationBatches)
      .where(eq(assistantPublicationBatches.userId, userId))
      .limit(1);
    if (batch) return false;
    const brand = await currentBrand(userId, tx);
    const offers = await currentOffers(preview.offers, config.layout, tx);
    if (
      !brand ||
      !offers ||
      offers.length !== INITIAL_DELIVERY_SIZE ||
      deliveryApprovalFingerprint(brand.fingerprint, offers) !== expected
    )
      return false;
    const selection: DeliverySelection[] = offers.map(({ supplierId, sku, fingerprint }) => ({
      supplierId,
      sku,
      fingerprint,
    }));
    const member = {
      memberLogin: access.login,
      memberPassword: encryptMemberPassword(access.password, userId, shopId),
    };
    const [saved] = await tx
      .insert(assistedDeliveries)
      .values({ userId, shopId, brand, selection, ...member })
      .onConflictDoUpdate({
        target: assistedDeliveries.userId,
        set: { shopId, brand, selection, ...member },
        setWhere: isNull(assistedDeliveries.startedAt),
      })
      .returning({ id: assistedDeliveries.id });
    return Boolean(saved);
  });
}

export async function cancelAssistedDelivery(userId: string, deliveryId: string) {
  return db.transaction(async (tx) => {
    await lockDeliveryUser(tx, userId);
    const current = await ownAssistedDelivery(userId, tx);
    if (current?.id !== deliveryId) {
      return 'changed';
    }

    if (current.startedAt) {
      return 'started';
    }

    const [removed] = await tx
      .delete(assistedDeliveries)
      .where(and(eq(assistedDeliveries.id, deliveryId), isNull(assistedDeliveries.startedAt)))
      .returning({ id: assistedDeliveries.id });
    return removed ? 'canceled' : 'changed';
  });
}

function eligibleDeliveries<T extends SelectedFields>(
  fields: T,
  executor: Reader = db,
  predicate?: SQL,
) {
  return executor
    .select(fields)
    .from(assistedDeliveries)
    .where(and(exists(entitledDeliveryAccount(assistedDeliveries.userId, executor)), predicate));
}

const eligibleCustomer = and(
  sql`(${user.banned} is not true or ${user.banExpires} <= now())`,
  effectiveProductAccess(),
);

export async function listAssistedDeliveries() {
  return eligibleDeliveries({
    id: assistedDeliveries.id,
    brandName: sql<string>`${assistedDeliveries.brand}->>'name'`,
    completedAt: assistedDeliveries.completedAt,
    operatorId: assistedDeliveries.operatorId,
  })
    .orderBy(
      sql`${assistedDeliveries.completedAt} asc nulls first`,
      asc(assistedDeliveries.requestedAt),
    )
    .limit(100);
}

export async function eligibleDelivery(id: string, executor: Reader = db) {
  const [row] = await eligibleDeliveries(deliveryColumns, executor, eq(assistedDeliveries.id, id));
  return row ?? null;
}

export function deliveryDownloadStillAllowed(delivery: Delivery, actor: DeliveryStaff) {
  return db.transaction(async (tx) => {
    if (!(await currentDeliveryStaff(tx, actor))) {
      return false;
    }

    const current = await eligibleDelivery(delivery.id, tx);
    return Boolean(
      current &&
      !current.completedAt &&
      current.operatorId === actor.userId &&
      deliveryReconciliationFingerprint(current) === deliveryReconciliationFingerprint(delivery),
    );
  });
}

async function currentOffers(
  selection: readonly DeliverySelection[],
  layout: DeliveryWorkbookLayout,
  executor: Reader,
) {
  if (!selection.length) {
    return null;
  }

  const rows = await executor
    .select({
      supplierId: supplierCatalog.supplierId,
      sku: supplierCatalog.sku,
      product: supplierCatalog.product,
    })
    .from(supplierCatalog)
    .where(
      or(
        ...selection.map(({ supplierId, sku }) =>
          and(eq(supplierCatalog.supplierId, supplierId), eq(supplierCatalog.sku, sku)),
        ),
      ),
    );
  const now = new Date();
  const offers = selection.flatMap((item) => {
    const row = rows.find(
      ({ supplierId, sku }) => supplierId === item.supplierId && sku === item.sku,
    );
    const offer = row && prepareDeliveryOffer(row.product, now);
    return offer?.fingerprint === item.fingerprint &&
      offer.sku === item.sku &&
      offer.supplierId === item.supplierId &&
      fitsDeliveryWorkbook(offer, layout)
      ? [offer]
      : [];
  });
  return offers.length === selection.length ? offers : null;
}

async function approvedOffers(delivery: Delivery, executor: Reader = db) {
  const config = deliveryConfiguration();
  if (!config || delivery.offerReviewId) {
    return null;
  }

  return currentOffers(remainingSelection(delivery), config.layout, executor);
}

export async function deliveryReadiness(delivery: Delivery, executor: Reader = db) {
  if (delivery.offerReviewId) return 'review';
  if (!remainingSelection(delivery).length) return 'ready';
  if (!deliveryConfiguration()) return 'template';
  if (
    !delivery.startedAt &&
    (await currentBrand(delivery.userId, executor))?.fingerprint !== delivery.brand.fingerprint
  )
    return 'brand';
  return (await approvedOffers(delivery, executor)) ? 'ready' : 'offers';
}

export async function deliveryWorkbook(delivery: Delivery, signal?: AbortSignal) {
  const config = deliveryConfiguration();
  const offers = await approvedOffers(delivery);
  if (!config || !offers) return null;
  const template = await readStorageObject(config.templateKey, MAX_TEMPLATE_BYTES, signal);
  return template ? fillDeliveryWorkbook(template, config.layout, offers) : null;
}

export async function claimAssistedDelivery(id: string, actor: DeliveryStaff) {
  const delivery = await eligibleDelivery(id);
  if (
    !delivery ||
    delivery.completedAt ||
    delivery.operatorId ||
    delivery.offerReviewId ||
    !isStoreLogoKey(delivery.userId, delivery.brand.logoImage)
  ) {
    return false;
  }

  const needsWorkbook = remainingSelection(delivery).length > 0;
  const [workbook, logo] = await Promise.all([
    needsWorkbook ? deliveryWorkbook(delivery) : true,
    readStorageObject(delivery.brand.logoImage, STORED_LOGO_MAX_BYTES),
  ]);
  if (!workbook || !logo) return false;
  return db.transaction(async (tx) => {
    if (!(await currentDeliveryStaff(tx, actor))) {
      return false;
    }

    await lockDeliveryUser(tx, delivery.userId);
    const current = await eligibleDelivery(id, tx);
    if (
      !current ||
      current.operatorId ||
      current.completedAt ||
      current.offerReviewId ||
      current.shopId !== delivery.shopId ||
      current.brand.fingerprint !== delivery.brand.fingerprint ||
      current.brand.logoImage !== delivery.brand.logoImage ||
      deliveryReconciliationFingerprint(current) !== deliveryReconciliationFingerprint(delivery) ||
      (await deliveryReadiness(current, tx)) !== 'ready'
    )
      return false;
    const [saved] = await tx
      .update(assistedDeliveries)
      .set({
        operatorId: actor.userId,
        assignmentId: randomUUID(),
        startedAt: current.startedAt ?? new Date(),
      })
      .where(
        and(
          eq(assistedDeliveries.id, id),
          isNull(assistedDeliveries.operatorId),
          isNull(assistedDeliveries.offerReviewId),
        ),
      )
      .returning({ id: assistedDeliveries.id });
    return Boolean(saved);
  });
}

/** Release a claimed delivery after the administrator reconciles any upload in the Seller Centre. */
export async function releaseAssistedDelivery(
  id: string,
  actor: DeliveryStaff,
  expected: string,
  review: boolean,
) {
  return db.transaction(async (tx) => {
    const staff = await currentDeliveryStaff(tx, actor);
    if (!staff || !hasAdminRole(staff.role)) {
      return false;
    }

    const [delivery] = await tx
      .select(deliveryColumns)
      .from(assistedDeliveries)
      .where(eq(assistedDeliveries.id, id))
      .for('update');
    if (
      !delivery?.startedAt ||
      delivery.completedAt ||
      delivery.offerReviewId ||
      deliveryReconciliationFingerprint(delivery) !== expected ||
      !(await eligibleDelivery(id, tx))
    )
      return false;
    if (
      review &&
      (!remainingSelection(delivery).length || (await deliveryReadiness(delivery, tx)) !== 'offers')
    )
      return false;
    if (!review && !delivery.operatorId) return false;
    await tx
      .update(assistedDeliveries)
      .set({
        operatorId: null,
        assignmentId: null,
        offerReviewId: review ? randomUUID() : null,
      })
      .where(eq(assistedDeliveries.id, id));
    return true;
  });
}

export async function confirmAssistedItems(
  id: string,
  actor: DeliveryStaff,
  expected: string,
  entered: (string | null)[],
  brandApplied: boolean,
) {
  return db.transaction(async (tx) => {
    const staff = await currentDeliveryStaff(tx, actor);
    if (!staff) {
      return false;
    }

    const [locked] = await tx
      .select(deliveryColumns)
      .from(assistedDeliveries)
      .where(eq(assistedDeliveries.id, id))
      .for('update');
    if (
      !locked?.startedAt ||
      (!hasAdminRole(staff.role) && locked.operatorId !== actor.userId) ||
      deliveryReconciliationFingerprint(locked) !== expected ||
      locked.completedAt ||
      locked.offerReviewId
    )
      return false;
    if (!(await eligibleDelivery(id, tx))) return false;
    const itemIds = locked.itemIds.map((previous, index) => previous ?? entered[index] ?? null);
    const confirmed = itemIds.filter((item) => item !== null);
    if (!confirmed.length || new Set(confirmed).size !== confirmed.length) return false;
    const completed = brandApplied && confirmed.length === INITIAL_DELIVERY_SIZE;
    await tx
      .update(assistedDeliveries)
      .set({
        itemIds,
        completedAt: completed ? new Date() : null,
        // Remove the member password as soon as delivery completes.
        ...(completed ? { memberPassword: null } : {}),
      })
      .where(eq(assistedDeliveries.id, id));
    return true;
  });
}

/** Reveal credentials only to the current assignee and record the disclosure. */
export async function revealDeliveryAccess(id: string, actor: DeliveryStaff, expected: string) {
  return db.transaction(async (tx) => {
    if (!(await currentDeliveryStaff(tx, actor))) {
      return null;
    }

    const [delivery] = await tx
      .select({
        ...deliveryColumns,
        memberLogin: assistedDeliveries.memberLogin,
        memberPassword: assistedDeliveries.memberPassword,
      })
      .from(assistedDeliveries)
      .where(
        and(
          eq(assistedDeliveries.id, id),
          eq(assistedDeliveries.operatorId, actor.userId),
          isNull(assistedDeliveries.completedAt),
        ),
      )
      .for('share');
    if (
      !delivery?.startedAt ||
      delivery.offerReviewId ||
      !delivery.memberLogin ||
      !delivery.memberPassword ||
      deliveryReconciliationFingerprint(delivery) !== expected ||
      !(await eligibleDelivery(id, tx))
    ) {
      return null;
    }

    let password: string;
    try {
      password = decryptMemberPassword(delivery.memberPassword, delivery.userId, delivery.shopId);
    } catch (error) {
      console.error('[assisted-delivery] Could not read the member password.', {
        deliveryId: delivery.id,
        errorKind: error instanceof Error ? error.name : typeof error,
      });
      return null;
    }

    await tx.insert(staffAuditLog).values({
      area: 'delivery',
      action: 'member-access-revealed',
      actorId: actor.userId,
      targetId: delivery.id,
      detail: { assignmentId: delivery.assignmentId },
    });
    return { login: delivery.memberLogin, password };
  });
}
