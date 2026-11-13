import { createHmac, randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { RESET_LINK_TTL_HOURS, VERIFICATION_LINK_TTL_HOURS } from '@/config/auth';
import { env } from '@/config/env';
import { sanitizeRedirect } from '@/features/auth/redirect';
import { db } from '@/server/db';
import { accountEmailJobs, user, verification } from '@/server/db/schema';
import { emailVerificationIdentifier } from './email-verification-token';
import { EmailDeliveryError, sendPasswordResetEmail, sendVerificationEmail } from './emails';
import { passwordResetIdentifier } from './password-reset-token';

const retryMinutes = [1, 5, 15] as const;
const jobExpiry = sql`statement_timestamp() + interval '30 minutes'`;
const readyAt = sql`statement_timestamp()`;

/** Grava o pedido antes de responder, exista ou não a conta com esse email. */
export async function enqueuePasswordRecovery(email: string, next: string | undefined) {
  await db.execute(sql`
    insert into ${accountEmailJobs} (id, kind, user_id, email, credential_version, next_path, expires_at)
    select ${randomUUID()}, 'password-reset', owner.id, owner.email, owner.credential_version,
      case when owner.id is not null then ${sanitizeRedirect(next) ?? null} end, ${jobExpiry}
    from (values (1)) as request(value)
    left join lateral (
      select id, email, credential_version from ${user} where email = ${email} for key share
    ) as owner on true
  `);
}

export async function enqueueEmailVerification(
  userId: string,
  email: string,
  expectedVersion: string | null,
  next: string | undefined,
) {
  await db.execute(sql`
    insert into ${accountEmailJobs} (id, kind, user_id, email, credential_version, next_path, expires_at)
    select ${randomUUID()}, 'verification', id, email, credential_version,
      ${sanitizeRedirect(next) ?? null}, ${jobExpiry}
    from ${user}
    where id = ${userId} and email = ${email} and not email_verified
      and credential_version is not distinct from ${expectedVersion}::uuid
    for key share
  `);
}

async function claimAccountEmail() {
  return db.transaction(async (tx) => {
    // Descarta em lotes os pedidos vencidos ou sem conta, sem atrasar os que podem ser enviados.
    await tx.execute(sql`
      with discarded as (
        select id from ${accountEmailJobs}
        where next_attempt_at <= statement_timestamp()
          and (user_id is null or expires_at <= statement_timestamp() or attempts >= ${retryMinutes.length})
        order by next_attempt_at, id
        limit 100
        for update skip locked
      )
      delete from ${accountEmailJobs} as jobs using discarded where jobs.id = discarded.id
    `);
    const [job] = await tx
      .select()
      .from(accountEmailJobs)
      .where(
        sql`${accountEmailJobs.nextAttemptAt} <= ${readyAt} and ${accountEmailJobs.userId} is not null
        and ${accountEmailJobs.expiresAt} > ${readyAt} and ${accountEmailJobs.attempts} < ${retryMinutes.length}`,
      )
      .orderBy(accountEmailJobs.nextAttemptAt, accountEmailJobs.id)
      .limit(1)
      .for('update', { skipLocked: true });
    if (!job) {
      return null;
    }

    const { id, attempts, userId, email } = job;
    const minutes = retryMinutes[attempts];
    if (minutes === undefined || !userId || !email) {
      await tx.delete(accountEmailJobs).where(eq(accountEmailJobs.id, id));
      return null;
    }

    const attempt = attempts + 1;
    await tx
      .update(accountEmailJobs)
      .set({
        attempts: attempt,
        nextAttemptAt: sql`clock_timestamp() + ${minutes} * interval '1 minute'`,
      })
      .where(eq(accountEmailJobs.id, id));
    return { ...job, userId, email, attempt };
  });
}

type ClaimedEmail = NonNullable<Awaited<ReturnType<typeof claimAccountEmail>>>;

async function prepareAccountEmail(job: ClaimedEmail) {
  const token = createHmac('sha256', env.BETTER_AUTH_SECRET)
    .update(`account-email:v1:${job.kind}:${job.id}`)
    .digest()
    .subarray(0, 24)
    .toString('base64url');
  const isReset = job.kind === 'password-reset';
  const identifier = isReset ? passwordResetIdentifier(token) : emailVerificationIdentifier(token);
  const ttl = isReset ? RESET_LINK_TTL_HOURS : VERIFICATION_LINK_TTL_HOURS;
  const ready = await db.transaction(async (tx) => {
    const [owner] = await tx
      .select({ id: user.id })
      .from(user)
      .where(
        and(
          eq(user.id, job.userId),
          eq(user.email, job.email),
          job.credentialVersion === null
            ? isNull(user.credentialVersion)
            : eq(user.credentialVersion, job.credentialVersion),
          isReset ? undefined : eq(user.emailVerified, false),
        ),
      )
      .for('update');
    if (!owner) {
      return false;
    }

    // Trava na ordem da conta e confere a reserva antes de criar o link.
    const [current] = await tx
      .select({ id: accountEmailJobs.id })
      .from(accountEmailJobs)
      .where(
        and(
          eq(accountEmailJobs.id, job.id),
          eq(accountEmailJobs.attempts, job.attempt),
          gt(accountEmailJobs.expiresAt, sql`clock_timestamp()`),
          gt(accountEmailJobs.nextAttemptAt, sql`clock_timestamp()`),
        ),
      )
      .for('update');
    if (!current) {
      return false;
    }

    await tx
      .insert(verification)
      .values({
        id: job.id,
        identifier,
        value: owner.id,
        expiresAt: sql`(clock_timestamp() at time zone 'UTC') + ${ttl} * interval '1 hour'`,
      })
      .onConflictDoNothing({ target: verification.id });
    const [proof] = await tx
      .select({ id: verification.id })
      .from(verification)
      .where(
        and(
          eq(verification.id, job.id),
          eq(verification.identifier, identifier),
          eq(verification.value, owner.id),
          gt(verification.expiresAt, sql`clock_timestamp() at time zone 'UTC'`),
        ),
      );
    return Boolean(proof);
  });
  if (!ready) {
    return null;
  }

  if (isReset) {
    const url = new URL(`/api/auth/reset-password/${token}`, env.BETTER_AUTH_URL);
    const callback = job.nextPath
      ? `/redefinir-senha?${new URLSearchParams({ next: job.nextPath })}`
      : '/redefinir-senha';
    url.searchParams.set('callbackURL', callback);
    return url.href;
  }

  const url = new URL('/api/auth/verify-email', env.BETTER_AUTH_URL);
  url.searchParams.set('token', token);
  if (job.nextPath) {
    url.searchParams.set('next', job.nextPath);
  }

  return url.href;
}

export async function processAccountEmail(): Promise<void> {
  const job = await claimAccountEmail();
  if (!job) {
    return;
  }

  const target = and(eq(accountEmailJobs.id, job.id), eq(accountEmailJobs.attempts, job.attempt));
  const url = await prepareAccountEmail(job);
  if (url) {
    const send = job.kind === 'password-reset' ? sendPasswordResetEmail : sendVerificationEmail;
    try {
      await send({ to: job.email, url });
    } catch (error) {
      const terminal =
        job.attempt === retryMinutes.length ||
        (error instanceof EmailDeliveryError && !error.retryable);
      console.error('[auth] Queued email delivery failed.', {
        jobId: job.id,
        kind: job.kind,
        attempt: job.attempt,
        terminal,
        errorKind: error instanceof Error ? error.name : typeof error,
      });
      if (!terminal) {
        return;
      }
    }
  }

  await db.delete(accountEmailJobs).where(target);
}
