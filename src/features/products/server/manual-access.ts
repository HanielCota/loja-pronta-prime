import { sql } from 'drizzle-orm';
import type { ProductId } from '@/config/products';
import type { db } from '@/server/db';
import { manualProductGrants, studentProducts } from '@/server/db/schema';
import { pauseSellBridgeAccountWithoutAccess } from '@/features/automatic-store/server/flow';

type ProductAccessChange = 'changed' | 'unchanged';
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Call under the account and mapping locks. Retain existing visit timestamps. */
export async function grantProductAccess(
  tx: Transaction,
  userId: string,
  product: ProductId,
  expiresAt: Date,
): Promise<ProductAccessChange> {
  await tx.insert(studentProducts).values({ userId, product }).onConflictDoNothing();
  const [granted] = await tx
    .insert(manualProductGrants)
    .values({ userId, product, expiresAt })
    .onConflictDoUpdate({
      target: [manualProductGrants.userId, manualProductGrants.product],
      set: { expiresAt },
      setWhere: sql`${manualProductGrants.expiresAt} is distinct from ${expiresAt}`,
    })
    .returning({ userId: manualProductGrants.userId });
  return granted ? 'changed' : 'unchanged';
}

/** Revoke entitlement sources even if the derived membership row is absent. */
export async function revokeProductAccess(
  tx: Transaction,
  userId: string,
  product: ProductId,
): Promise<ProductAccessChange> {
  const {
    rows: [result],
  } = await tx.execute<{ changed: boolean }>(sql`
    with membership as (
      delete from student_products where user_id = ${userId} and product = ${product}
      returning 1
    ), manual as (
      delete from manual_product_grants where user_id = ${userId} and product = ${product}
      returning 1
    ), historical as (
      update historical_sll_purchases set revoked_at = now()
      where ${product} = 'sll' and user_id = ${userId} and revoked_at is null
      returning 1
    ), exclusions as (
      insert into hotmart_purchase_access_revocations (transaction, product)
      select p.transaction, m.access from hotmart_purchases p
      join hotmart_product_mappings m on m.product_ucode = p.product_ucode
      where p.user_id = ${userId} and p.active and m.access = ${product}
      on conflict (transaction, product) do nothing
      returning 1
    )
    select exists (select 1 from membership) or exists (select 1 from manual)
      or exists (select 1 from historical) or exists (select 1 from exclusions) as changed
  `);
  if (!result?.changed) return 'unchanged';
  // Como no reembolso da Hotmart: a conta pendente no SellBridge para e o CPF guardado é apagado
  // (só se nenhuma outra fonte ainda dá acesso à Loja Pronta; a função confere).
  if (product === 'loja-pronta') await pauseSellBridgeAccountWithoutAccess(tx, userId);
  return 'changed';
}
