import { randomUUID } from 'node:crypto';
import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { isStoreLogoKey } from '@/features/brand/logo-key';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { VISIT_MINUTES } from '@/features/staff/visit-window';
import { db } from '@/server/db';
import {
  session,
  storeBannerKits,
  storeBrand,
  storeOnboarding,
  studentProducts,
  user,
} from '@/server/db/schema';
import { brandFingerprint } from '../../server/fingerprint';
import { bannerDraftSchema, type BannerDraft } from '../model';

export async function readBannerKit(userId: string) {
  const [kit] = await db.select().from(storeBannerKits).where(eq(storeBannerKits.userId, userId));
  return kit ?? null;
}

/** Read one committed export snapshot with the live account, session and grant predicates. */
export async function readBannerExport(userId: string, sessionId: string) {
  const [row] = await db
    .select({
      name: storeBrand.name,
      logoImage: storeBrand.logoImage,
      description: storeBrand.description,
      kit: {
        title: storeBannerKits.title,
        subtitle: storeBannerKits.subtitle,
        palette: storeBannerKits.palette,
        revision: storeBannerKits.revision,
        brandFingerprint: storeBannerKits.brandFingerprint,
        approvedAt: storeBannerKits.approvedAt,
      },
    })
    .from(user)
    .innerJoin(session, and(eq(session.userId, user.id), eq(session.id, sessionId)))
    .innerJoin(
      studentProducts,
      and(eq(studentProducts.userId, user.id), eq(studentProducts.product, 'loja-pronta')),
    )
    .innerJoin(storeOnboarding, eq(storeOnboarding.userId, user.id))
    .innerJoin(storeBrand, eq(storeBrand.userId, user.id))
    .leftJoin(storeBannerKits, eq(storeBannerKits.userId, user.id))
    .where(
      and(
        eq(user.id, userId),
        sql`${user.banned} is not true`,
        eq(user.mustChangePassword, false),
        sql`${session.expiresAt} > statement_timestamp() at time zone 'UTC'`,
        or(
          isNull(session.impersonatedBy),
          sql`${session.createdAt} + make_interval(mins => ${VISIT_MINUTES}) > statement_timestamp() at time zone 'UTC'`,
        ),
        effectiveProductAccess(),
        isNotNull(storeOnboarding.completedAt),
        isNotNull(storeBrand.completedAt),
      ),
    );
  if (!row?.name || !row.description || !isStoreLogoKey(userId, row.logoImage)) {
    return null;
  }

  return { ...row, name: row.name, logoImage: row.logoImage };
}

/** Lock the brand first, so edits cannot approve a different snapshot concurrently. */
export async function saveBannerKit(userId: string, revision: string | null, draft: BannerDraft) {
  const parsed = bannerDraftSchema.parse(draft);
  return db.transaction(async (tx) => {
    const [brand] = await tx
      .select()
      .from(storeBrand)
      .where(eq(storeBrand.userId, userId))
      .for('update');
    if (
      !brand?.completedAt ||
      !brand.name ||
      !isStoreLogoKey(userId, brand.logoImage) ||
      !brand.description
    ) {
      return false;
    }

    const [existing] = await tx
      .select()
      .from(storeBannerKits)
      .where(eq(storeBannerKits.userId, userId));
    if ((existing?.revision ?? null) !== revision) return false;
    const values = {
      ...parsed,
      revision: randomUUID(),
      brandFingerprint: brandFingerprint(brand),
      approvedAt: null,
      updatedAt: new Date(),
    };
    await tx
      .insert(storeBannerKits)
      .values({ userId, ...values })
      .onConflictDoUpdate({ target: storeBannerKits.userId, set: values });
    return true;
  });
}

export async function approveBannerKit(userId: string, revision: string) {
  return db.transaction(async (tx) => {
    const [brand] = await tx
      .select()
      .from(storeBrand)
      .where(eq(storeBrand.userId, userId))
      .for('update');
    if (
      !brand?.completedAt ||
      !brand.name ||
      !brand.description ||
      !isStoreLogoKey(userId, brand.logoImage)
    ) {
      return false;
    }

    const [approved] = await tx
      .update(storeBannerKits)
      .set({
        approvedAt: sql`coalesce(${storeBannerKits.approvedAt}, statement_timestamp() at time zone 'UTC')`,
      })
      .where(
        and(
          eq(storeBannerKits.userId, userId),
          eq(storeBannerKits.revision, revision),
          eq(storeBannerKits.brandFingerprint, brandFingerprint(brand)),
        ),
      )
      .returning({ revision: storeBannerKits.revision });
    return Boolean(approved);
  });
}
