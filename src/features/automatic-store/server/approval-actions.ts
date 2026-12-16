'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireAdmin } from '@/features/admin/server/access';
import { requireStaff } from '@/features/staff/server/staff-guard';
import { STORE_SETUPS_PATH } from '../store-approval-paths';
import { approveStoreSetup, changeStoreTemplate, retryStoreSetup } from './approval';
import { saveStoreAutopilot } from './autopilot';
import { db } from '@/server/db';
import { staffAuditLog } from '@/server/db/schema';

function errorKind(error: unknown) {
  return error instanceof Error ? error.name : typeof error;
}

const userIdSchema = z.string().trim().min(1).max(128);

export async function approveStoreSetupAction(form: FormData) {
  const { user, session } = await requireStaff(STORE_SETUPS_PATH, 'stores.deliver');
  const userId = userIdSchema.safeParse(form.get('userId'));
  if (!userId.success || session.impersonatedBy) redirect(STORE_SETUPS_PATH);
  const path = `${STORE_SETUPS_PATH}/${encodeURIComponent(userId.data)}`;
  const approved = await approveStoreSetup(userId.data, user.id).catch((error: unknown) => {
    console.error('[store-setup] Approval failed.', { errorKind: errorKind(error) });
    return false;
  });
  revalidatePath(STORE_SETUPS_PATH);
  redirect(`${path}?resultado=${approved ? 'aprovada' : 'indisponivel'}`);
}

const retryResults = {
  retried: 'nova-tentativa',
  catalog: 'catalogo-indisponivel',
  nothing_left: 'nada-pendente',
  unavailable: 'indisponivel',
  not_configured: 'sem-conexao',
} as const;

export async function retryStoreSetupAction(form: FormData) {
  const { user, session } = await requireStaff(STORE_SETUPS_PATH, 'stores.deliver');
  const userId = userIdSchema.safeParse(form.get('userId'));
  if (!userId.success || session.impersonatedBy) redirect(STORE_SETUPS_PATH);
  const path = `${STORE_SETUPS_PATH}/${encodeURIComponent(userId.data)}`;
  const result = await retryStoreSetup(userId.data, user.id).catch((error: unknown) => {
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
  const changed = await changeStoreTemplate(userId.data, templateId.data, user.id).catch(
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
  const { user } = await requireAdmin(STORE_SETUPS_PATH);
  const autopilot = form.get('autopilot') === 'on';
  await saveStoreAutopilot(autopilot, user.id);
  await db.insert(staffAuditLog).values({
    area: 'settings',
    action: autopilot ? 'store-autopilot-on' : 'store-autopilot-off',
    actorId: user.id,
    targetId: null,
    detail: null,
  });
  revalidatePath(STORE_SETUPS_PATH);
  redirect(`${STORE_SETUPS_PATH}?resultado=${autopilot ? 'piloto-ligado' : 'piloto-desligado'}`);
}
