import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { union } from 'drizzle-orm/pg-core';
import type { db } from '@/server/db';
import {
  learningLessonProgress,
  learningTrackProgress,
  logoStudio,
  sellBridgeOnboarding,
  sellBridgeSelections,
  sellBridgeSetupItems,
  sellBridgeSetupReceipts,
  sllPlanIntake,
  storeBannerKits,
  storeBrand,
  storeOnboarding,
  stores,
} from '@/server/db/schema';
import type { ProgressResetCounts } from '../progress-reset';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const total = (rows: unknown[][]) => rows.reduce((sum, deleted) => sum + deleted.length, 0);

/**
 * Apaga a montagem da loja e o progresso das aulas de uma aluna. Conta, senha, compras, acessos,
 * conexão com a Shopee e o histórico do que já foi enviado à Shopee ficam: o que já está na loja
 * dela na Shopee não some daqui. Roda dentro da transação de quem chamou.
 */
export async function deleteStudentProgress(
  tx: Transaction,
  userId: string,
): Promise<ProgressResetCounts> {
  // Os itens da montagem SellBridge só se ligam à aluna pelo setup_id: saem antes dos donos.
  const setupIds = union(
    tx
      .select({ id: sellBridgeOnboarding.setupId })
      .from(sellBridgeOnboarding)
      .where(and(eq(sellBridgeOnboarding.userId, userId), isNotNull(sellBridgeOnboarding.setupId))),
    tx
      .select({ id: sellBridgeSetupReceipts.setupId })
      .from(sellBridgeSetupReceipts)
      .where(eq(sellBridgeSetupReceipts.userId, userId)),
  );
  const store = [
    await tx
      .delete(sellBridgeSetupItems)
      .where(inArray(sellBridgeSetupItems.setupId, setupIds))
      .returning({ id: sellBridgeSetupItems.setupId }),
    await tx
      .delete(sellBridgeSetupReceipts)
      .where(eq(sellBridgeSetupReceipts.userId, userId))
      .returning({ id: sellBridgeSetupReceipts.userId }),
    await tx
      .delete(sellBridgeSelections)
      .where(eq(sellBridgeSelections.userId, userId))
      .returning({ id: sellBridgeSelections.userId }),
    await tx
      .delete(sellBridgeOnboarding)
      .where(eq(sellBridgeOnboarding.userId, userId))
      .returning({ id: sellBridgeOnboarding.userId }),
    await tx
      .delete(storeBannerKits)
      .where(eq(storeBannerKits.userId, userId))
      .returning({ id: storeBannerKits.userId }),
    await tx
      .delete(logoStudio)
      .where(eq(logoStudio.userId, userId))
      .returning({ id: logoStudio.userId }),
    await tx
      .delete(storeBrand)
      .where(eq(storeBrand.userId, userId))
      .returning({ id: storeBrand.userId }),
    await tx
      .delete(storeOnboarding)
      .where(eq(storeOnboarding.userId, userId))
      .returning({ id: storeOnboarding.userId }),
    await tx.delete(stores).where(eq(stores.userId, userId)).returning({ id: stores.userId }),
  ];
  const lessons = [
    await tx
      .delete(learningLessonProgress)
      .where(eq(learningLessonProgress.userId, userId))
      .returning({ id: learningLessonProgress.userId }),
    await tx
      .delete(learningTrackProgress)
      .where(eq(learningTrackProgress.userId, userId))
      .returning({ id: learningTrackProgress.userId }),
    await tx
      .delete(sllPlanIntake)
      .where(eq(sllPlanIntake.userId, userId))
      .returning({ id: sllPlanIntake.userId }),
  ];

  return { store: total(store), lessons: total(lessons) };
}
