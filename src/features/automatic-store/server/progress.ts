import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { sellBridgeOnboarding } from '@/server/db/schema';
import { progressSummary, type StoreProgress } from '../journey';
import { readJourney, readSetupItems } from './flow';

/** O que o card e a página de volta da Shopee mostram. Lê só as tabelas da Loja Pronta. */
export async function readStoreProgress(userId: string): Promise<StoreProgress | null> {
  const journey = await readJourney(userId);
  if (journey === null) return null;
  const onboarding = journey.onboarding;
  const setupId = onboarding?.setupId ?? null;
  const items = setupId === null ? [] : await readSetupItems(setupId);
  return {
    step: journey.step,
    summary: items.length === 0 ? null : progressSummary(items),
    shopUrl: onboarding?.shopUrl ?? null,
    connectionStatus: onboarding?.connectionStatus ?? null,
    connectionFailure: onboarding?.connectionFailure ?? null,
    noticePending:
      (journey.step === 'live' || journey.step === 'failed') &&
      (onboarding?.noticeSeenAt ?? null) === null,
  };
}

export async function markStoreNoticeSeen(userId: string) {
  await db
    .update(sellBridgeOnboarding)
    .set({ noticeSeenAt: new Date() })
    .where(eq(sellBridgeOnboarding.userId, userId));
}
