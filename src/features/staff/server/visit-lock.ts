import { sql } from 'drizzle-orm';
import { revokeSessions } from '@/server/auth/session-revocation';
import type { db } from '@/server/db';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Fecha as visitas anteriores desta pessoa da equipe antes de abrir outra, registrando a saída
 * de cada uma (as vencidas também).
 */
export async function closeOpenVisits(tx: Transaction, staffId: string): Promise<void> {
  const now = sql`statement_timestamp() at time zone 'UTC'`;
  await revokeSessions(tx, sql`impersonated_by = ${staffId} and expires_at > ${now}`, 'replaced');
  await revokeSessions(tx, sql`impersonated_by = ${staffId} and expires_at <= ${now}`, 'expired');
}
