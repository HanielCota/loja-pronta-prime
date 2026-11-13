'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireProductAction } from '@/features/products/server/access';
import { saveCategoryExperiment } from './experiment-write';

const positiveInteger = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().positive().safe());
const selectionSchema = z.object({
  left: positiveInteger,
  right: positiveInteger,
  minViews: positiveInteger.pipe(z.number().max(1_000_000)),
});

export async function createCategoryExperiment(form: FormData): Promise<void> {
  return runAsStudent('createCategoryExperiment', async () => {
    const { userId, session } = await requireProductAction('sll');
    const parsed = selectionSchema.safeParse({
      left: form.get('left'),
      right: form.get('right'),
      minViews: form.get('minViews'),
    });
    if (!parsed.success || parsed.data.left === parsed.data.right) {
      redirect('/sll/comparar-categorias?resultado=invalid');
    }

    if (!(await saveCategoryExperiment({ userId, sessionId: session.session.id }, parsed.data))) {
      redirect('/sll/comparar-categorias?resultado=unavailable');
    }

    revalidatePath('/sll/comparar-categorias');
    redirect('/sll/comparar-categorias?resultado=saved');
  });
}
