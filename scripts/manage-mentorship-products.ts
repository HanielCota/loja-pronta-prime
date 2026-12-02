import { and, eq, inArray, sql } from 'drizzle-orm';
import { replayPendingHotmartEvents } from '@/features/hotmart/server/replay-events';
import { db } from '@/server/db';
import { hotmartProductIds } from '@/server/db/schema';

const [operation, ...args] = process.argv.slice(2);
const productIds = [...new Set(args.map(Number))];
if (
  (operation !== 'configure' && operation !== 'replay') ||
  !args.length ||
  args.some((arg) => !/^\d+$/.test(arg)) ||
  productIds.some((id) => !Number.isSafeInteger(id) || id <= 0)
) {
  console.error(
    'Usage: manage-mentorship-products <configure|replay> <product-id> [product-id...]',
  );
  process.exit(1);
}

try {
  await db.transaction(async (tx) => {
    if (operation === 'configure') {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('hotmart-product-mappings'))`);
      const offers = productIds.map<typeof hotmartProductIds.$inferInsert>((productId) => ({
        productId,
        access: 'mentorship',
        expert: 'ze',
      }));
      await tx
        .insert(hotmartProductIds)
        .values(offers)
        .onConflictDoNothing({ target: hotmartProductIds.productId });
    }

    const configured = await tx
      .select({ id: hotmartProductIds.productId })
      .from(hotmartProductIds)
      .where(
        and(
          eq(hotmartProductIds.access, 'mentorship'),
          eq(hotmartProductIds.expert, 'ze'),
          inArray(hotmartProductIds.productId, productIds),
        ),
      );

    if (configured.length !== productIds.length) {
      throw new Error('Every requested ID must belong to the Zé Mauro mentorship.');
    }
  });

  if (operation === 'configure') {
    console.info(JSON.stringify({ configuredProductIds: productIds }));
  } else {
    const result = await replayPendingHotmartEvents({ productIds });
    console.info(JSON.stringify({ productIds, ...result }));
    if (result.failed) {
      process.exitCode = 1;
    }
  }
} finally {
  await db.$client.end();
}
