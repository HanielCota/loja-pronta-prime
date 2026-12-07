import { createHmac } from 'node:crypto';
import { and, eq, lte } from 'drizzle-orm';
import { FIRST_PASSWORD_LINK_TTL_HOURS } from '@/config/auth';
import { env } from '@/config/env';
import type { db } from '@/server/db';
import { verification } from '@/server/db/schema';
import {
  PASSWORD_RESET_TOKEN_PATTERN,
  passwordResetIdentifier,
  RESET_PASSWORD_PREFIX,
} from './password-reset-token';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const firstPasswordTtlMs = FIRST_PASSWORD_LINK_TTL_HOURS * 60 * 60_000;

function firstPasswordVerificationId(userId: string) {
  return `hotmart-first-access:${userId}`;
}

/** The user row stays locked while a retryable, one-time link is prepared. */
export async function getFirstPasswordLink(
  tx: Transaction,
  userId: string,
  firstAttempt: boolean,
  nonce: string | null,
) {
  const id = firstPasswordVerificationId(userId);
  const now = new Date();
  // Só a linha da fila e a da verificação não refazem o link: falta o segredo da aplicação.
  const derived = nonce
    ? createHmac('sha256', env.BETTER_AUTH_SECRET)
        .update(`hotmart-first-password:v1\0${userId}\0${nonce}`)
        .digest()
        .subarray(0, 24)
        .toString('base64url')
    : null;
  let token: string;
  let legacyInvitation = false;

  if (firstAttempt) {
    if (!derived) {
      throw new Error('Missing first-access link nonce.');
    }

    token = derived;
    const values = {
      identifier: passwordResetIdentifier(token),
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
    const [saved] = await tx
      .select({
        identifier: verification.identifier,
        expiresAt: verification.expiresAt,
        createdAt: verification.createdAt,
      })
      .from(verification)
      .where(and(eq(verification.id, id), eq(verification.value, userId)));

    if (!saved || saved.expiresAt <= now) {
      return null;
    }

    if (derived) {
      if (saved.identifier !== passwordResetIdentifier(derived)) {
        return null;
      }

      token = derived;
    } else {
      // Mantém o link exato dos emails de primeiro acesso já tentados antes desta mudança.
      const legacy = saved.identifier.slice(RESET_PASSWORD_PREFIX.length);
      if (
        !saved.identifier.startsWith(RESET_PASSWORD_PREFIX) ||
        !PASSWORD_RESET_TOKEN_PATTERN.test(legacy)
      ) {
        return null;
      }

      token = legacy;
    }

    // Preserve both the link and email body for Resend retries already in flight at deploy time.
    legacyInvitation = saved.expiresAt.getTime() - saved.createdAt.getTime() < firstPasswordTtlMs;
  }

  const url = new URL(`/api/auth/reset-password/${token}`, env.BETTER_AUTH_URL);
  url.searchParams.set('callbackURL', '/redefinir-senha');
  return { url: url.href, legacyInvitation };
}
