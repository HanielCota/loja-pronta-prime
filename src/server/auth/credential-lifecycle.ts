import { randomUUID } from 'node:crypto';
import { and, eq, like } from 'drizzle-orm';
import type { db } from '@/server/db';
import { account, accountEmailJobs, session, user, verification } from '@/server/db/schema';
import { VERIFY_EMAIL_PREFIX } from './email-verification-token';
import { RESET_PASSWORD_PREFIX } from './password-reset-token';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function revokeEmailVerificationLinks(tx: Transaction, userId: string) {
  await tx
    .delete(accountEmailJobs)
    .where(and(eq(accountEmailJobs.userId, userId), eq(accountEmailJobs.kind, 'verification')));
  await tx
    .delete(verification)
    .where(
      and(eq(verification.value, userId), like(verification.identifier, `${VERIFY_EMAIL_PREFIX}%`)),
    );
}

export async function revokePasswordResetLinks(tx: Transaction, userId: string) {
  await tx
    .delete(accountEmailJobs)
    .where(and(eq(accountEmailJobs.userId, userId), eq(accountEmailJobs.kind, 'password-reset')));
  await tx
    .delete(verification)
    .where(
      and(
        eq(verification.value, userId),
        like(verification.identifier, `${RESET_PASSWORD_PREFIX}%`),
      ),
    );
}

/** The caller holds the user's row lock throughout the credential or role change. */
export async function revokeAccountAccess(
  tx: Transaction,
  userId: string,
  clearPassword: boolean,
  revokeVisits = false,
) {
  if (clearPassword) {
    await tx
      .update(account)
      .set({ password: null })
      .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')));
  }
  await tx
    .update(user)
    .set({
      credentialVersion: randomUUID(),
      ...(clearPassword ? { mustChangePassword: false, usesDefaultStudentPassword: false } : {}),
    })
    .where(eq(user.id, userId));
  await tx.delete(session).where(eq(session.userId, userId));
  if (revokeVisits) {
    await tx.delete(session).where(eq(session.impersonatedBy, userId));
  }

  await revokePasswordResetLinks(tx, userId);
}
