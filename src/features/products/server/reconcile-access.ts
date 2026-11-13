import { and, eq, sql } from 'drizzle-orm';
import type { ProductId } from '@/config/products';
import type { db } from '@/server/db';
import { studentProducts } from '@/server/db/schema';
import { effectiveProductAccess } from './eligibility';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Call under the mapping lock and the account advisory lock. */
export async function reconcileProductAccess(tx: Transaction, userId: string, product: ProductId) {
  const eligible = effectiveProductAccess(userId, product);
  const {
    rows: [access],
  } = await tx.execute<{ eligible: boolean }>(sql`select ${eligible} as eligible`);
  if (access?.eligible) {
    await tx.insert(studentProducts).values({ userId, product }).onConflictDoNothing();
    return;
  }

  await tx
    .delete(studentProducts)
    .where(and(eq(studentProducts.userId, userId), eq(studentProducts.product, product)));
}

/** Call under the exclusive mapping lock. Keep the existing membership and visit timestamps. */
export async function reconcileMappedBuyers(
  tx: Transaction,
  productUcode: string,
  product: ProductId,
) {
  const eligible = effectiveProductAccess(sql`buyer.user_id`, product);
  await tx.execute(sql`
    with buyers as materialized (
      select distinct user_id from hotmart_purchases
      where product_ucode = ${productUcode} and active and user_id is not null
    ), access as materialized (
      select buyer.user_id, ${eligible} as eligible from buyers buyer
    ), added as (
      insert into student_products (user_id, product)
      select user_id, ${product} from access where eligible
      on conflict (user_id, product) do nothing
    )
    delete from student_products as membership using access
    where membership.user_id = access.user_id and membership.product = ${product}
      and not access.eligible
  `);
}
