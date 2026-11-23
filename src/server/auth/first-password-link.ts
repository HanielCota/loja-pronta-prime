import { randomBytes } from 'node:crypto';
import { eq, lte } from 'drizzle-orm';
import { FIRST_PASSWORD_LINK_TTL_HOURS } from '@/config/auth';
import { env } from '@/config/env';
import type { db } from '@/server/db';
import { verification } from '@/server/db/schema';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const resetIdentifierPrefix = 'reset-password:';
const firstPasswordTtlMs = FIRST_PASSWORD_LINK_TTL_HOURS * 60 * 60_000;

function firstPasswordVerificationId(userId: string) {
  return `hotmart-first-access:${userId}`;
}

/** The user row stays locked while a retryable, one-time Better Auth link is prepared. */
export async function getFirstPasswordLink(tx: Transaction, userId: string, firstAttempt: boolean) {
  const id = firstPasswordVerificationId(userId);
  const now = new Date();
  let token: string;
  let legacyInvitation = false;

  if (firstAttempt) {
    token = randomBytes(24).toString('base64url');
    const values = {
      identifier: `${resetIdentifierPrefix}${token}`,
      expiresAt: new Date(now.getTime() + firstPasswordTtlMs),
      createdAt: now,
    };
    const [issued] = await tx
      .insert(verification)
      .values({ id, value: userId, ...values })
      .onConflictDoUpdate({
        target: verification.id,
        set: values,
        setWhere: lte(verification.expiresAt, now),
      })
      .returning({ id: verification.id });

    if (!issued) {
      return null;
    }
  } else {
    const saved = await tx.query.verification.findFirst({ where: eq(verification.id, id) });

    if (!saved || saved.expiresAt <= now) {
      return null;
    }

    // Preserve both the link and email body for Resend retries already in flight at deploy time.
    token = saved.identifier.slice(resetIdentifierPrefix.length);
    legacyInvitation = saved.expiresAt.getTime() - saved.createdAt.getTime() < firstPasswordTtlMs;
  }

  const url = new URL(`/api/auth/reset-password/${token}`, env.BETTER_AUTH_URL);
  url.searchParams.set('callbackURL', '/redefinir-senha');
  return { url: url.href, legacyInvitation };
}

export async function revokeFirstPasswordLink(tx: Transaction, userId: string) {
  await tx.delete(verification).where(eq(verification.id, firstPasswordVerificationId(userId)));
}
