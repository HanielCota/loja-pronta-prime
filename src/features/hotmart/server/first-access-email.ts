import { randomBytes } from 'node:crypto';
import { and, eq, exists, isNotNull, lte, notExists, or, sql } from 'drizzle-orm';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { EmailDeliveryError, sendFirstPasswordEmail } from '@/server/auth/emails';
import { getFirstPasswordLink } from '@/server/auth/first-password-link';
import { db } from '@/server/db';
import { account, hotmartFirstAccessEmails, studentProducts, user } from '@/server/db/schema';
import { mentorshipPurchaseExists } from './mentorship-purchase';

const retryDelays = [1, 5, 15].map((minutes) => minutes * 60_000);

async function claimFirstAccessEmail() {
  return db.transaction(async (tx) => {
    const [pending] = await tx
      .select()
      .from(hotmartFirstAccessEmails)
      .where(lte(hotmartFirstAccessEmails.nextAttemptAt, sql`statement_timestamp()`))
      .orderBy(hotmartFirstAccessEmails.nextAttemptAt)
      .limit(1)
      .for('update', { skipLocked: true });
    if (!pending) {
      return null;
    }

    const { userId, email, attempts } = pending;
    const target = eq(hotmartFirstAccessEmails.userId, userId);
    const retryDelay = retryDelays[attempts];
    if (retryDelay === undefined) {
      await tx.delete(hotmartFirstAccessEmails).where(target);
      return null;
    }

    const [student] = await tx
      .select({ id: user.id })
      .from(user)
      .where(
        and(
          eq(user.id, userId),
          eq(user.email, email),
          eq(user.role, 'user'),
          eq(user.banned, false),
          or(
            exists(
              tx
                .select({ id: studentProducts.userId })
                .from(studentProducts)
                .where(and(eq(studentProducts.userId, userId), effectiveProductAccess())),
            ),
            mentorshipPurchaseExists(userId),
          ),
          or(
            and(eq(user.usesDefaultStudentPassword, true), eq(user.mustChangePassword, true)),
            notExists(
              tx
                .select({ id: account.id })
                .from(account)
                .where(
                  and(
                    eq(account.userId, userId),
                    eq(account.providerId, 'credential'),
                    isNotNull(account.password),
                  ),
                ),
            ),
          ),
        ),
      )
      .for('update');
    if (!student) {
      await tx.delete(hotmartFirstAccessEmails).where(target);
      return null;
    }

    // O nonce fica na fila para as novas tentativas repetirem exatamente o mesmo link.
    const firstAttempt = attempts === 0;
    const linkNonce = firstAttempt ? randomBytes(24).toString('base64url') : pending.linkNonce;
    const invitation = await getFirstPasswordLink(tx, userId, firstAttempt, linkNonce);
    if (!invitation) {
      await tx.delete(hotmartFirstAccessEmails).where(target);
      return null;
    }

    // Reserve the attempt before calling Resend so a restart can safely retry the same link.
    const attempt = attempts + 1;
    await tx
      .update(hotmartFirstAccessEmails)
      .set({
        attempts: attempt,
        linkNonce,
        nextAttemptAt: sql`clock_timestamp() + ${retryDelay} * interval '1 millisecond'`,
      })
      .where(target);
    return { userId, email, invitation, attempt };
  });
}

export async function processHotmartFirstAccessEmail(): Promise<void> {
  const claimed = await claimFirstAccessEmail();
  if (!claimed) {
    return;
  }

  const { userId, email, invitation, attempt } = claimed;
  // Um envio anterior pode terminar depois que outra tentativa já reservou a linha.
  const target = and(
    eq(hotmartFirstAccessEmails.userId, userId),
    eq(hotmartFirstAccessEmails.attempts, attempt),
  );
  try {
    await sendFirstPasswordEmail({ to: email, ...invitation });
  } catch (error) {
    const kind = error instanceof Error ? error.name : typeof error;
    console.error(`[hotmart] First-access email attempt ${attempt} failed (${kind}).`);
    if (
      (error instanceof EmailDeliveryError && !error.retryable) ||
      attempt === retryDelays.length
    ) {
      await db.delete(hotmartFirstAccessEmails).where(target);
    }

    return;
  }

  await db.delete(hotmartFirstAccessEmails).where(target);
}
