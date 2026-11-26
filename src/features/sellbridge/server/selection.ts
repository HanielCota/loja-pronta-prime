import { and, eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { sellBridgeSelections } from '@/server/db/schema';
import type { SupplierCatalogArea } from '../catalog-links';

type Selection = typeof sellBridgeSelections.$inferInsert;

export async function readSupplierSelection(userId: string, area: SupplierCatalogArea) {
  const [selection] = await db
    .select()
    .from(sellBridgeSelections)
    .where(and(eq(sellBridgeSelections.userId, userId), eq(sellBridgeSelections.area, area)));

  return selection;
}

export async function writeSupplierSelection(values: Omit<Selection, 'version'>, version: number) {
  const { userId, area, ...selection } = values;

  if (version === 0) {
    const [inserted] = await db
      .insert(sellBridgeSelections)
      .values({ ...values, version: 1 })
      .onConflictDoNothing()
      .returning({ version: sellBridgeSelections.version });

    return Boolean(inserted);
  }

  const [updated] = await db
    .update(sellBridgeSelections)
    .set({ ...selection, version: version + 1 })
    .where(
      and(
        eq(sellBridgeSelections.userId, userId),
        eq(sellBridgeSelections.area, area),
        eq(sellBridgeSelections.version, version),
      ),
    )
    .returning({ version: sellBridgeSelections.version });

  return Boolean(updated);
}
