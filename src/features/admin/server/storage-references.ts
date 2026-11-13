import { sql } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  learningBanners,
  learningContentBlocks,
  learningNodeDrafts,
  learningNodeHistory,
  learningTracks,
} from '@/server/db/schema';
import { storage } from '@/server/storage';

/** Check live, draft and historical references before removing a storage object. */
export async function isStorageKeyInUse(key: string): Promise<boolean> {
  const result = await db.execute<{ used: boolean }>(sql`
    select (
      exists (select 1 from ${learningTracks} where ${learningTracks.coverStorageKey} = ${key})
      or exists (select 1 from ${learningBanners} where ${learningBanners.imageStorageKey} = ${key})
      or exists (
        select 1 from ${learningContentBlocks} where ${learningContentBlocks.data} ->> 'storageKey' = ${key}
      )
      or exists (
        select 1 from ${learningNodeDrafts} where strpos(${learningNodeDrafts.data}::text, ${key}) > 0
      )
      or exists (
        select 1 from ${learningNodeHistory} where strpos(${learningNodeHistory.data}::text, ${key}) > 0
      )
    ) as used
  `);
  return result.rows[0]?.used !== false;
}

/** Clean up an unreferenced object after the database change has committed. */
export async function removeStorageKeyIfUnused(key: string | null | undefined, context: string) {
  if (!key) return;
  try {
    if (await isStorageKeyInUse(key)) return;
    await storage().remove(key);
  } catch (error) {
    console.error(`[${context}] Could not remove an unused object.`, {
      errorKind: error instanceof Error ? error.name : typeof error,
    });
  }
}
