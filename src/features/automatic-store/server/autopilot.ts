import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { staffAuditLog, storeSetupSettings } from '@/server/db/schema';
import {
  hasCurrentAdminSession,
  type AdminSessionActor,
} from '@/features/admin/server/current-session';

const SETTINGS_ID = 'main';

/** Sem linha salva, o piloto automático fica desligado: o suporte aprova cada loja. */
export async function readStoreAutopilot() {
  const [row] = await db
    .select({ autopilot: storeSetupSettings.autopilot })
    .from(storeSetupSettings)
    .where(eq(storeSetupSettings.id, SETTINGS_ID));
  return row?.autopilot === true;
}

/**
 * Liga ou desliga o piloto e grava o registro na mesma transação, com a sessão de administrador
 * conferida até o fim. `false` quando a pessoa não é mais administradora (nada muda).
 */
export async function saveStoreAutopilot(autopilot: boolean, actor: AdminSessionActor) {
  return db.transaction(async (tx) => {
    if (!(await hasCurrentAdminSession(tx, actor))) return false;
    await tx
      .insert(storeSetupSettings)
      .values({ id: SETTINGS_ID, autopilot, updatedBy: actor.userId })
      .onConflictDoUpdate({
        target: storeSetupSettings.id,
        set: { autopilot, updatedBy: actor.userId, updatedAt: new Date() },
      });
    await tx.insert(staffAuditLog).values({
      area: 'settings',
      action: autopilot ? 'store-autopilot-on' : 'store-autopilot-off',
      actorId: actor.userId,
      targetId: null,
      detail: null,
    });
    return true;
  });
}
