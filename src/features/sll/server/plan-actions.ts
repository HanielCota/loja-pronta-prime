'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { refresh } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { requireProductAction } from '@/features/products/server/access';
import { recordAssistantIntake } from '@/features/assistant/server/plans';
import { isSllPlanStoreAge } from '../plan-intake';

export type SllPlanIntakeActionResult = { saved: boolean; message: string };

/** Save the first intake answer after rechecking access inside the write transaction. */
export async function saveSllPlanIntake(
  _previous: SllPlanIntakeActionResult,
  formData: FormData,
): Promise<SllPlanIntakeActionResult> {
  return runAsStudent('saveSllPlanIntake', async () => {
    const storeAge = formData.get('storeAge');
    if (!isSllPlanStoreAge(storeAge)) {
      return { saved: false, message: 'Escolha uma opção para continuar.' };
    }

    try {
      const { userId } = await requireProductAction('sll');
      if (!(await recordAssistantIntake(userId, storeAge, true))) {
        return { saved: false, message: 'Não foi possível salvar sua resposta. Tente novamente.' };
      }

      // Refresh only the requesting student's screen.
      refresh();
      return { saved: true, message: 'Resposta salva. Seu plano está pronto para começar.' };
    } catch (error) {
      unstable_rethrow(error);
      return { saved: false, message: 'Não foi possível salvar sua resposta. Tente novamente.' };
    }
  });
}
