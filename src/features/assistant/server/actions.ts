'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireProductAction } from '@/features/products/server/access';
import { requireAdmin } from '@/features/admin/server/access';
import {
  archiveAssistantPlan,
  createAssistantPlan,
  prepareAssistantPlaybookDrafts,
  publishAssistantPlaybook,
  recordAssistantIntake,
  setAssistantTask,
} from './plans';
import { planContextSchema, planNeedsHistory, planActionSchema, playbookSchema } from '../model';
import { requestStoreCollection } from './collection-request';

export async function startAssistantPlan(form: FormData): Promise<void> {
  return runAsStudent('startAssistantPlan', async () => {
    const { userId } = await requireProductAction('sll');
    const storeAge = planContextSchema.shape.storeAge.safeParse(form.get('storeAge'));
    if (!storeAge.success) {
      redirect('/sll/plano?resultado=invalid');
    }

    // Loja com sete dias ou mais começa pela leitura dos dados: o caminho escolhido não é usado.
    if (planNeedsHistory(storeAge.data)) {
      const saved = await recordAssistantIntake(userId, storeAge.data);
      // O menu do SLL (no layout) passa a mostrar "Meu plano" depois do pedido.
      if (saved) revalidatePath('/sll', 'layout');
      redirect(`/sll/plano?resultado=${saved ? 'history' : 'invalid'}`);
    }

    const parsed = planContextSchema.safeParse({
      storeAge: storeAge.data,
      strategy: form.get('strategy'),
    });
    if (!parsed.success) {
      redirect('/sll/plano?resultado=invalid');
    }

    const plan = await createAssistantPlan(userId, parsed.data);
    revalidatePath('/sll', 'layout');
    redirect(`/sll/plano?resultado=${plan ? 'started' : 'preparing'}`);
  });
}

export async function markAssistantTask(form: FormData): Promise<void> {
  return runAsStudent('markAssistantTask', async () => {
    const { userId } = await requireProductAction('sll');
    const id = z.uuid().safeParse(form.get('planId'));
    const actionId = planActionSchema.shape.id.safeParse(form.get('actionId'));
    const completed = z.enum(['true', 'false']).safeParse(form.get('completed'));
    if (!id.success || !actionId.success || !completed.success) {
      redirect('/sll/plano?resultado=invalid');
    }

    const saved = await setAssistantTask(userId, id.data, actionId.data, completed.data === 'true');
    revalidatePath('/sll/plano');
    redirect(`/sll/plano?resultado=${saved ? 'task-saved' : 'invalid'}`);
  });
}

export async function restartAssistantPlan(): Promise<void> {
  return runAsStudent('restartAssistantPlan', async () => {
    const { userId } = await requireProductAction('sll');
    if (!(await archiveAssistantPlan(userId))) {
      redirect('/sll/plano?resultado=invalid');
    }

    revalidatePath('/sll/plano');
    redirect('/sll/plano');
  });
}

export async function queueStoreCollection(): Promise<void> {
  return runAsStudent('queueStoreCollection', async () => {
    const { userId, session } = await requireProductAction('sll');
    if (!(await requestStoreCollection({ userId, sessionId: session.session.id }))) {
      redirect('/sll/plano?resultado=connection-required');
    }

    revalidatePath('/sll/plano');
    redirect('/sll/plano?resultado=queued');
  });
}

export async function saveAssistantPlaybook(form: FormData): Promise<void> {
  const session = await requireAdmin('/admin/assistente');
  const strategy = form.get('strategy');
  const actions = Array.from({ length: 7 }, (_, index) => ({
    id: `dia-${index + 1}`,
    day: index + 1,
    title: form.get(`title-${index + 1}`),
    description: form.get(`description-${index + 1}`),
    lessonId: form.get(`lesson-${index + 1}`) || null,
  }));
  const parsed = playbookSchema.safeParse({ strategy, title: form.get('title'), actions });
  if (!parsed.success) {
    redirect('/admin/assistente?resultado=invalid');
  }

  const saved = await publishAssistantPlaybook(
    parsed.data,
    session.user.id,
    form.get('mode') === 'publish',
  );
  if (!saved.length) {
    redirect('/admin/assistente?resultado=lesson-unavailable');
  }

  revalidatePath('/admin/assistente');
  revalidatePath('/sll/plano');
  redirect('/admin/assistente?resultado=saved');
}

export async function prepareStarterPlaybooks(): Promise<void> {
  const session = await requireAdmin('/admin/assistente');
  await prepareAssistantPlaybookDrafts(session.user.id);
  revalidatePath('/admin/assistente');
  redirect('/admin/assistente?resultado=saved');
}
