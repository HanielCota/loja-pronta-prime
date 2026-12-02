import { and, eq, inArray, sql } from 'drizzle-orm';
import type { db } from '@/server/db';
import { env } from '@/config/env';
import { hotmartProductIds, hotmartProductMappings } from '@/server/db/schema';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const productIdentityConflict = 'ID e código do produto incompatíveis; acesso não alterado.';

/** Call under the mapping lock before assigning an ordinary product to these codes. */
export async function includesMentorshipCode(tx: Transaction, codes: string[]) {
  if (
    env.HOTMART_MENTORSHIP_PRODUCT_UCODE &&
    codes.includes(env.HOTMART_MENTORSHIP_PRODUCT_UCODE)
  ) {
    return true;
  }

  const identity = await tx.query.hotmartProductIds.findFirst({
    columns: { productId: true },
    where: and(
      eq(hotmartProductIds.access, 'mentorship'),
      inArray(hotmartProductIds.productUcode, codes),
    ),
  });
  return Boolean(identity);
}

/** Call under the mapping lock, before taking purchase/account locks. */
export async function resolveProductIdentity(
  tx: Transaction,
  product: { ucode: string; id?: number | undefined },
) {
  if (product.id !== undefined) {
    // Serialize both first binding and concurrent deliveries for the same identity.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`hotmart-id:${product.id}`}))`);
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`hotmart-ucode:${product.ucode}`}))`,
    );
  }
  const mapping = await tx.query.hotmartProductMappings.findMany({
    where: eq(hotmartProductMappings.productUcode, product.ucode),
  });
  const bound = await tx.query.hotmartProductIds.findFirst({
    where: eq(hotmartProductIds.productUcode, product.ucode),
  });
  if (product.id === undefined) {
    return {
      mapping,
      conflict: bound?.access === 'mentorship' && mapping.length > 0,
      mentorship:
        bound?.access === 'mentorship' ||
        (!bound && !mapping.length && product.ucode === env.HOTMART_MENTORSHIP_PRODUCT_UCODE),
    };
  }

  const identity =
    bound?.productId === product.id
      ? bound
      : await tx.query.hotmartProductIds.findFirst({
          where: eq(hotmartProductIds.productId, product.id),
        });
  if (
    (bound && bound.productId !== product.id) ||
    (identity?.productUcode && identity.productUcode !== product.ucode) ||
    (identity &&
      mapping.some((item) => item.access !== identity.access || item.expert !== identity.expert))
  ) {
    return { mapping: [], conflict: true, mentorship: false };
  }

  if (!identity) {
    return {
      mapping,
      conflict: false,
      mentorship: !mapping.length && product.ucode === env.HOTMART_MENTORSHIP_PRODUCT_UCODE,
    };
  }

  if (!identity.productUcode) {
    await tx
      .update(hotmartProductIds)
      .set({ productUcode: product.ucode })
      .where(eq(hotmartProductIds.productId, product.id));
  }

  if (identity.access === 'mentorship') {
    return { mapping, conflict: false, mentorship: true };
  }

  // Preserve ucode joins used by refunds, account access and expert selection.
  if (!mapping.length) {
    const [alias] = await tx
      .insert(hotmartProductMappings)
      .values({
        productUcode: product.ucode,
        access: identity.access,
        expert: identity.expert,
        primary: false,
      })
      .returning();
    mapping.push(alias!);
  }
  return { mapping, conflict: false, mentorship: false };
}
