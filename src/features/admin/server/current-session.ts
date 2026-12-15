import { asc, eq, inArray, sql } from 'drizzle-orm';
import { hasAdminRole } from '@/lib/account-roles';
import { needsFirstPassword } from '@/features/auth/first-password';
import type { db } from '@/server/db';
import { session, user } from '@/server/db/schema';

export type AdminSessionActor = { userId: string; sessionId: string };
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Trava as duas contas sempre na mesma ordem, mesmo com duas admins editando uma à outra. */
export async function lockAdminAccountTarget(
  tx: Transaction,
  actor: AdminSessionActor,
  targetId: string,
) {
  const accounts = await tx
    .select({
      id: user.id,
      email: user.email,
      role: user.role,
      banned: user.banned,
      mustChangePassword: user.mustChangePassword,
      emailVerified: user.emailVerified,
      credentialVersion: user.credentialVersion,
    })
    .from(user)
    .where(inArray(user.id, [actor.userId, targetId]))
    .orderBy(asc(user.id))
    .for('no key update');
  if (
    !canAdminister(accounts.find((account) => account.id === actor.userId)) ||
    !(await lockActiveAdminSession(tx, actor))
  ) {
    return { status: 'admin_changed' } as const;
  }

  const target = accounts.find((account) => account.id === targetId);
  const self = accounts.find((account) => account.id === actor.userId)!;
  return target
    ? ({ status: 'ready', target, actor: self } as const)
    : ({ status: 'missing' } as const);
}

/** Match the initiating session and use account-before-session lock ordering for writes. */
export async function hasCurrentAdminSession(
  tx: Transaction,
  actor: AdminSessionActor,
): Promise<boolean> {
  const [account] = await tx
    .select({ role: user.role, banned: user.banned, mustChangePassword: user.mustChangePassword })
    .from(user)
    .where(eq(user.id, actor.userId))
    .for('share');
  if (!canAdminister(account)) {
    return false;
  }

  return lockActiveAdminSession(tx, actor);
}

function canAdminister(
  account?: Pick<typeof user.$inferSelect, 'role' | 'banned' | 'mustChangePassword'>,
) {
  return !!account && !account.banned && !needsFirstPassword(account) && hasAdminRole(account.role);
}

async function lockActiveAdminSession(tx: Transaction, actor: AdminSessionActor) {
  const {
    rows: [active],
  } = await tx.execute<{ valid: boolean }>(sql`
    with locked_session as materialized (
      select ${session.expiresAt} as expires_at
      from ${session}
      where ${session.id} = ${actor.sessionId}
        and ${session.userId} = ${actor.userId}
        and ${session.impersonatedBy} is null
      for share
    )
    select expires_at > clock_timestamp() at time zone 'UTC' as valid from locked_session
  `);
  return active?.valid === true;
}
