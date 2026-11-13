import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, RESET_LINK_TTL_HOURS } from '@/config/auth';
import { env } from '@/config/env';
import { db } from '@/server/db';
import { account, user, verification } from '@/server/db/schema';
import { auth } from './auth';
import { revokeAccountAccess, revokeEmailVerificationLinks } from './credential-lifecycle';
import { sendPasswordResetEmail } from './emails';
import {
  PASSWORD_RESET_TOKEN_PATTERN,
  passwordResetIdentifier,
  RESET_PASSWORD_PREFIX,
} from './password-reset-token';
import { isRetiredStudentPassword } from './student-password';

async function findPasswordRecovery(token: string) {
  if (!PASSWORD_RESET_TOKEN_PATTERN.test(token)) {
    return undefined;
  }

  // Old email links keep working until their original expiry.
  const identifiers = [passwordResetIdentifier(token), `${RESET_PASSWORD_PREFIX}${token}`];
  const [candidate] = await db
    .select({
      id: verification.id,
      identifier: verification.identifier,
      userId: verification.value,
    })
    .from(verification)
    .where(
      and(
        inArray(verification.identifier, identifiers),
        gt(verification.expiresAt, sql`clock_timestamp() at time zone 'UTC'`),
      ),
    )
    .limit(1);
  return candidate;
}

/** Opening an email link checks its expiry without consuming it. */
export async function hasPasswordRecoveryLink(token: string): Promise<boolean> {
  return (await findPasswordRecovery(token)) !== undefined;
}

/** Issue a compatible link while the requested email still belongs to the locked account. */
export async function sendRecoveryLink(email: string, redirectTo: string, expectedUserId?: string) {
  const token = await db.transaction(async (tx) => {
    const [owner] = await tx
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.email, email), expectedUserId ? eq(user.id, expectedUserId) : undefined))
      .for('update');
    if (!owner) {
      return null;
    }

    const generatedToken = randomBytes(24).toString('base64url');
    await tx.insert(verification).values({
      id: randomUUID(),
      identifier: passwordResetIdentifier(generatedToken),
      value: owner.id,
      expiresAt: sql`(clock_timestamp() at time zone 'UTC') + ${RESET_LINK_TTL_HOURS} * interval '1 hour'`,
    });
    return generatedToken;
  });
  if (!token) {
    return false;
  }

  const url = new URL(`/api/auth/reset-password/${token}`, env.BETTER_AUTH_URL);
  url.searchParams.set('callbackURL', redirectTo);
  await sendPasswordResetEmail({ to: email, url: url.href });
  return true;
}

/** Consume the link, replace the credential and revoke sessions under the same account lock. */
export async function completePasswordRecovery(token: string, password: string): Promise<boolean> {
  if (
    password.length < PASSWORD_MIN_LENGTH ||
    password.length > PASSWORD_MAX_LENGTH ||
    isRetiredStudentPassword(password)
  ) {
    return false;
  }

  const candidate = await findPasswordRecovery(token);
  if (!candidate) {
    return false;
  }

  // Hash before taking the lock. The transaction checks the exact token again afterwards.
  const { password: passwordService } = await auth.$context;
  const hash = await passwordService.hash(password);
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
          eq(verification.identifier, candidate.identifier),
          eq(verification.value, owner.id),
          gt(verification.expiresAt, sql`clock_timestamp() at time zone 'UTC'`),
        ),
      )
      .returning({ id: verification.id });
    if (!consumed) {
      return false;
    }

    const [credential] = await tx
      .update(account)
      .set({ password: hash })
      .where(and(eq(account.userId, owner.id), eq(account.providerId, 'credential')))
      .returning({ id: account.id });
    if (!credential) {
      await tx.insert(account).values({
        id: randomUUID(),
        userId: owner.id,
        accountId: owner.id,
        providerId: 'credential',
        password: hash,
      });
    }

    await tx
      .update(user)
      .set({ emailVerified: true, mustChangePassword: false, usesDefaultStudentPassword: false })
      .where(eq(user.id, owner.id));
    await revokeAccountAccess(tx, owner.id, false, true);
    await revokeEmailVerificationLinks(tx, owner.id);
    return true;
  });
}
