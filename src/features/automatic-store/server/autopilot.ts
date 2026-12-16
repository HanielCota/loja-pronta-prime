import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { storeSetupSettings } from '@/server/db/schema';

const SETTINGS_ID = 'main';

/** Sem linha salva, o piloto automático fica desligado: o suporte aprova cada loja. */
export async function readStoreAutopilot() {
  const [row] = await db
    .select({ autopilot: storeSetupSettings.autopilot })
    .from(storeSetupSettings)
    .where(eq(storeSetupSettings.id, SETTINGS_ID));
  return row?.autopilot === true;
}

export async function saveStoreAutopilot(autopilot: boolean, actorId: string) {
  await db
    .insert(storeSetupSettings)
    .values({ id: SETTINGS_ID, autopilot, updatedBy: actorId })
    .onConflictDoUpdate({
      target: storeSetupSettings.id,
      set: { autopilot, updatedBy: actorId, updatedAt: new Date() },
    });
}
