import { and, eq, isNull, sql } from 'drizzle-orm';
import { needsFirstPassword } from '@/features/auth/first-password';
import { hasStaffPermission } from '@/features/staff/staff-access';
import type { db } from '@/server/db';
import { session, user } from '@/server/db/schema';

export type DeliveryStaff = { userId: string; sessionId: string };
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Lock staff access in account-before-session order until the delivery operation commits. */
export async function currentDeliveryStaff(tx: Transaction, actor: DeliveryStaff) {
  const [account] = await tx
    .select({ role: user.role, banned: user.banned, mustChangePassword: user.mustChangePassword })
    .from(user)
    .where(eq(user.id, actor.userId))
    .for('share');
  if (
    !account ||
    account.banned ||
    needsFirstPassword(account) ||
    !hasStaffPermission(account.role, 'stores.deliver')
  ) {
    return null;
  }

  const [active] = await tx
    .select({ id: session.id })
    .from(session)
    .where(
      and(
        eq(session.id, actor.sessionId),
        eq(session.userId, actor.userId),
        isNull(session.impersonatedBy),
        sql`${session.expiresAt} > statement_timestamp() at time zone 'UTC'`,
      ),
    )
    .for('share');
  return active ? account : null;
}
