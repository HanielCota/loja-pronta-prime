import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { auth } from '@/server/auth/auth';
import { revokePasswordResetLinks } from '@/server/auth/credential-lifecycle';
import { isRetiredStudentPassword } from '@/server/auth/student-password';
import { revokeSessions } from '@/server/auth/session-revocation';
import { db } from '@/server/db';
import { account, session, user } from '@/server/db/schema';
import type { AuthErrorCode } from '../error-codes';

/** Change the password and revoke other sessions and recovery links while keeping this session. */
export async function changeOwnPassword(
  userId: string,
  keepToken: string,
  currentPassword: string,
  newPassword: string,
): Promise<AuthErrorCode | null> {
  if (isRetiredStudentPassword(newPassword)) return 'retired_password';
  const context = await auth.$context;
  const [credential] = await db
    .select({ id: account.id, password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')));
  if (
    !credential?.password ||
    !(await context.password.verify({ hash: credential.password, password: currentPassword }))
  )
    return 'wrong_current_password';
  // Hash before opening the transaction to keep the account lock short.
  const password = await context.password.hash(newPassword);
  return db.transaction(async (tx) => {
    const [owner] = await tx
      .select({ banned: user.banned, mustChangePassword: user.mustChangePassword })
      .from(user)
      .where(eq(user.id, userId))
      .for('no key update');
    if (!owner || owner.banned || owner.mustChangePassword) return 'session_expired';
    const [active] = await tx
      .select({ id: session.id })
      .from(session)
      .where(
        and(
          eq(session.userId, userId),
          eq(session.token, keepToken),
          isNull(session.impersonatedBy),
          gt(session.expiresAt, new Date()),
        ),
      )
      .for('update');
    if (!active) return 'session_expired';
    // Recheck the credential in case it changed while the new password was hashed.
    const [changed] = await tx
      .update(account)
      .set({ password, updatedAt: new Date() })
      .where(
        and(
          eq(account.id, credential.id),
          eq(account.userId, userId),
          eq(account.password, credential.password!),
        ),
      )
      .returning({ id: account.id });
    if (!changed) return 'wrong_current_password';
    await tx
      .update(user)
      .set({ credentialVersion: randomUUID(), usesDefaultStudentPassword: false })
      .where(eq(user.id, userId));
    // As visitas abertas por esta conta também caem: a senha nova encerra o que a antiga abriu.
    await revokeSessions(
      tx,
      sql`(${session.userId} = ${userId} and ${session.id} <> ${active.id})
        or ${session.impersonatedBy} = ${userId}`,
      'credentialsChanged',
    );
    await revokePasswordResetLinks(tx, userId);
    return null;
  });
}
