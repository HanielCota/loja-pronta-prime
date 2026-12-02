import { and, eq, inArray } from 'drizzle-orm';
import { replayPendingHotmartEvents } from '@/features/hotmart/server/replay-events';
import { db } from '@/server/db';
import { hotmartProductIds } from '@/server/db/schema';

const args = process.argv.slice(2);
const productIds = [...new Set(args.map(Number))];
if (
  !args.length ||
  args.some((arg) => !/^\d+$/.test(arg)) ||
  productIds.some((id) => !Number.isSafeInteger(id) || id <= 0)
) {
  console.error('Usage: replay-mentorship-purchases <product-id> [product-id...]');
  process.exit(1);
}

try {
  const configured = await db
    .select({ id: hotmartProductIds.productId })
    .from(hotmartProductIds)
    .where(
      and(
        eq(hotmartProductIds.access, 'mentorship'),
        inArray(hotmartProductIds.productId, productIds),
      ),
    );

  if (configured.length !== productIds.length) {
    throw new Error('Every requested product ID must be configured for mentorship.');
  }

  const result = await replayPendingHotmartEvents({ productIds });
  console.info(JSON.stringify({ productIds, ...result }));
  if (result.failed) {
    process.exitCode = 1;
  }
} finally {
  await db.$client.end();
}
