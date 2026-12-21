'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireAdmin } from '@/features/admin/server/access';
import { requireStaff } from '@/features/staff/server/staff-guard';
import { STORE_SETUPS_PATH } from '../store-approval-paths';
import { parseSetupRevision } from '../store-approval';
import { approveStoreSetup, changeStoreTemplate, retryStoreSetup } from './approval';
import { saveStoreAutopilot } from './autopilot';

function errorKind(error: unknown) {
  return error instanceof Error ? error.name : typeof error;
}

const userIdSchema = z.string().trim().min(1).max(128);

const approvalResults = {
  approved: 'aprovada',
  changed: 'pedido-mudou',
  unavailable: 'indisponivel',
  staff_changed: 'sem-acesso',
} as const;

export async function approveStoreSetupAction(form: FormData) {
  const { user, session } = await requireStaff(STORE_SETUPS_PATH, 'stores.deliver');
  const userId = userIdSchema.safeParse(form.get('userId'));
  if (!userId.success || session.impersonatedBy) redirect(STORE_SETUPS_PATH);
  const path = `${STORE_SETUPS_PATH}/${encodeURIComponent(userId.data)}`;
  // Sem a versão conferida (página antiga, aberta antes desta regra), pede para conferir de novo.
  const revision = parseSetupRevision(form.get('revision'));
  if (revision === null) redirect(`${path}?resultado=${approvalResults.changed}`);
  const actor = { userId: user.id, sessionId: session.id };
  const result = await approveStoreSetup(userId.data, actor, revision).catch((error: unknown) => {
    console.error('[store-setup] Approval failed.', { errorKind: errorKind(error) });
    return 'unavailable' as const;
  });
  revalidatePath(STORE_SETUPS_PATH);
  redirect(`${path}?resultado=${approvalResults[result]}`);
}

const retryResults = {
  retried: 'nova-tentativa',
  catalog: 'catalogo-indisponivel',
  nothing_left: 'nada-pendente',
  unavailable: 'indisponivel',
  not_configured: 'sem-conexao',
  staff_changed: 'sem-acesso',
} as const;

export async function retryStoreSetupAction(form: FormData) {
  const { user, session } = await requireStaff(STORE_SETUPS_PATH, 'stores.deliver');
  const userId = userIdSchema.safeParse(form.get('userId'));
  if (!userId.success || session.impersonatedBy) redirect(STORE_SETUPS_PATH);
  const path = `${STORE_SETUPS_PATH}/${encodeURIComponent(userId.data)}`;
  const actor = { userId: user.id, sessionId: session.id };
  const result = await retryStoreSetup(userId.data, actor).catch((error: unknown) => {
    console.error('[store-setup] Retry failed.', { errorKind: errorKind(error) });
    return 'unavailable' as const;
  });
  revalidatePath(STORE_SETUPS_PATH);
  redirect(`${path}?resultado=${retryResults[result]}`);
}

export async function changeStoreTemplateAction(form: FormData) {
  const { user, session } = await requireStaff(STORE_SETUPS_PATH, 'stores.deliver');
  const userId = userIdSchema.safeParse(form.get('userId'));
  const templateId = z.uuid().safeParse(form.get('templateId'));
  if (!userId.success || session.impersonatedBy) redirect(STORE_SETUPS_PATH);
  const path = `${STORE_SETUPS_PATH}/${encodeURIComponent(userId.data)}`;
  if (!templateId.success) redirect(`${path}?resultado=modelo-invalido`);
  const actor = { userId: user.id, sessionId: session.id };
  const changed = await changeStoreTemplate(userId.data, templateId.data, actor).catch(
    (error: unknown) => {
      console.error('[store-setup] Template change failed.', { errorKind: errorKind(error) });
      return false;
    },
  );
  revalidatePath(STORE_SETUPS_PATH);
  redirect(`${path}?resultado=${changed ? 'modelo-trocado' : 'indisponivel'}`);
}

/** Só o administrador liga ou desliga o piloto automático: vale para todas as lojas. */
export async function saveStoreAutopilotAction(form: FormData) {
  const { user, session } = await requireAdmin(STORE_SETUPS_PATH);
  const autopilot = form.get('autopilot') === 'on';
  const saved = await saveStoreAutopilot(autopilot, { userId: user.id, sessionId: session.id });
  revalidatePath(STORE_SETUPS_PATH);
  if (!saved) redirect(`${STORE_SETUPS_PATH}?resultado=sem-acesso`);
  redirect(`${STORE_SETUPS_PATH}?resultado=${autopilot ? 'piloto-ligado' : 'piloto-desligado'}`);
}
