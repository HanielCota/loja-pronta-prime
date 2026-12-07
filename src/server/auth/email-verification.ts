import { and, eq, gt, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { user, verification } from '@/server/db/schema';
import { revokeEmailVerificationLinks } from './credential-lifecycle';
import {
  EMAIL_VERIFICATION_TOKEN_PATTERN,
  emailVerificationIdentifier,
} from './email-verification-token';

/** Confirm the original account only while its link is still valid under the account lock. */
export async function confirmAccountEmail(token: string): Promise<boolean> {
  if (!EMAIL_VERIFICATION_TOKEN_PATTERN.test(token)) {
    return false;
  }

  const identifier = emailVerificationIdentifier(token);
  const expiresAfterNow = gt(verification.expiresAt, sql`clock_timestamp() at time zone 'UTC'`);
  const [candidate] = await db
    .select({ id: verification.id, userId: verification.value })
    .from(verification)
    .where(and(eq(verification.identifier, identifier), expiresAfterNow))
    .limit(1);
  if (!candidate) {
    return false;
  }

  return db.transaction(async (tx) => {
    const [owner] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, candidate.userId))
      .for('update');
    if (!owner) {
      return false;
    }

    const [consumed] = await tx
      .delete(verification)
      .where(
        and(
          eq(verification.id, candidate.id),
          eq(verification.identifier, identifier),
          eq(verification.value, owner.id),
          expiresAfterNow,
        ),
      )
      .returning({ id: verification.id });
    if (!consumed) {
      return false;
    }

    await tx.update(user).set({ emailVerified: true }).where(eq(user.id, owner.id));
    await revokeEmailVerificationLinks(tx, owner.id);
    return true;
  });
}
