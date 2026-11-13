import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { VERIFICATION_LINK_TTL_HOURS } from '@/config/auth';
import { env } from '@/config/env';
import { sanitizeRedirect } from '@/features/auth/redirect';
import { db } from '@/server/db';
import { user, verification } from '@/server/db/schema';
import { revokeEmailVerificationLinks, VERIFY_EMAIL_PREFIX } from './credential-lifecycle';
import { sendVerificationEmail } from './emails';

export const EMAIL_VERIFICATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;

function verificationIdentifier(token: string): string {
  const digest = createHash('sha256').update(token).digest('base64url');
  return `${VERIFY_EMAIL_PREFIX}${digest}`;
}

/** Issue proof for the account and address seen during sign-in. */
export async function sendAccountVerification(
  userId: string,
  email: string,
  expectedVersion: string | null,
  next: string | undefined,
): Promise<void> {
  const token = await db.transaction(async (tx) => {
    const [owner] = await tx
      .select({ id: user.id })
      .from(user)
      .where(
        and(
          eq(user.id, userId),
          eq(user.email, email),
          eq(user.emailVerified, false),
          expectedVersion === null
            ? isNull(user.credentialVersion)
            : eq(user.credentialVersion, expectedVersion),
        ),
      )
      .for('update');
    if (!owner) {
      return null;
    }

    const generatedToken = randomBytes(24).toString('base64url');
    await tx.insert(verification).values({
      id: randomUUID(),
      identifier: verificationIdentifier(generatedToken),
      value: owner.id,
      expiresAt: new Date(Date.now() + VERIFICATION_LINK_TTL_HOURS * 60 * 60_000),
    });
    return generatedToken;
  });
  if (!token) {
    return;
  }

  const url = new URL('/api/auth/verify-email', env.BETTER_AUTH_URL);
  url.searchParams.set('token', token);
  const destination = sanitizeRedirect(next);
  if (destination) {
    url.searchParams.set('next', destination);
  }

  await sendVerificationEmail({ to: email, url: url.href });
}

/** Confirm the original account only while its link is still valid under the account lock. */
export async function confirmAccountEmail(token: string): Promise<boolean> {
  if (!EMAIL_VERIFICATION_TOKEN_PATTERN.test(token)) {
    return false;
  }

  const identifier = verificationIdentifier(token);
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
