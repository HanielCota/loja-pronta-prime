import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { sellBridgeOnboarding } from '@/server/db/schema';
import { getVisit } from '@/features/auth/server/session';
import { toSafeWebUrl } from '@/lib/urls';
import { progressSummary, type StoreProgress } from '../journey';
import { readJourney, readSetupItems } from './flow';

/** A equipe vendo a conta da aluna ("Entrar como aluna"): as páginas só leem. */
export async function isStaffVisit() {
  return (await getVisit()) !== null;
}

/**
 * O que o card e a página de volta da Shopee mostram. Lê só as tabelas da Loja Pronta. Durante a
 * visita da equipe não põe a conta na fila nem chama o SellBridge (contaria como a aluna).
 */
export async function readStoreProgress(userId: string): Promise<StoreProgress | null> {
  const journey = await readJourney(userId, { readOnly: await isStaffVisit() });
  if (journey === null) return null;
  const onboarding = journey.onboarding;
  const setupId = onboarding?.setupId ?? null;
  const items = setupId === null ? [] : await readSetupItems(setupId);
  return {
    step: journey.step,
    summary: items.length === 0 ? null : progressSummary(items),
    // Endereço gravado antes da conferência de https pode não servir como link.
    shopUrl: toSafeWebUrl(onboarding?.shopUrl ?? '') ?? null,
    connectionStatus: onboarding?.connectionStatus ?? null,
    connectionFailure: onboarding?.connectionFailure ?? null,
    noticePending:
      (journey.step === 'live' || journey.step === 'failed') &&
      (onboarding?.noticeSeenAt ?? null) === null,
  };
}

/** O aviso de fim é da aluna: a visita da equipe não o marca como visto. */
export async function markStoreNoticeSeen(userId: string) {
  if (await isStaffVisit()) return;
  await db
    .update(sellBridgeOnboarding)
    .set({ noticeSeenAt: new Date() })
    .where(eq(sellBridgeOnboarding.userId, userId));
}
