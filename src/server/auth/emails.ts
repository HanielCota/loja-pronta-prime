import { createHash } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { env } from '@/config/env';
import { authEmailMessage } from '@/features/auth/email-message';
import type { AuthEmailKind } from '@/features/auth/email-message';

type AuthEmail = {
  to: string;
  url: string;
};

const MAX_ATTEMPTS = 3;
const TIMEOUT_MS = 10_000;
const CONCURRENT_REQUEST = 'concurrent_idempotent_requests';

/** Classify delivery failures without exposing recipients, links or raw provider messages. */
export class EmailDeliveryError extends Error {
  constructor(
    code: string,
    readonly retryable = false,
  ) {
    super('Could not deliver the account email.');
    this.name = `EmailDeliveryError:${code}`;
  }
}

/**
 * Allow development and isolated tests to capture links without delivering real emails, even
 * when Resend credentials are configured. Production ignores the flag.
 */
function deliveryDisabled() {
  return process.env.NODE_ENV !== 'production' && process.env.EMAIL_DELIVERY === 'log';
}

async function deliver(
  kind: AuthEmailKind,
  { to, url }: AuthEmail,
  legacyInvitation = false,
): Promise<void> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || deliveryDisabled()) {
    if (process.env.NODE_ENV === 'production') throw new EmailDeliveryError('not_configured');
    // Keep links available for local testing when the provider is disabled.
    console.info(`[auth] ${kind} link (development only): ${url}`);
    return;
  }

  const body = JSON.stringify({
    from: `Escala Shop <${env.EMAIL_FROM}>`,
    to: [to],
    ...authEmailMessage(kind, url, legacyInvitation),
    ...(env.EMAIL_REPLY_TO ? { reply_to: env.EMAIL_REPLY_TO } : {}),
  });
  // O mesmo link tem a mesma chave em todas as tentativas, sem carregar dados da aluna.
  const idempotencyKey = createHash('sha256').update(`${kind}\n${to}\n${url}`).digest('hex');

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let response: Response;
    try {
      // Avoid logging raw provider messages.
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      if (attempt === MAX_ATTEMPTS - 1) {
        throw new EmailDeliveryError('network_error', true);
      }

      await setTimeout(1000 * 2 ** attempt);
      continue;
    }

    if (response.ok) {
      const data: unknown = await response.json().catch(() => null);
      if (
        data &&
        typeof data === 'object' &&
        'id' in data &&
        typeof data.id === 'string' &&
        data.id
      )
        return;
      throw new EmailDeliveryError('missing_id', true);
    }

    let retryable = response.status === 429 || response.status >= 500;
    if (response.status === 409) {
      const error: unknown = await response.json().catch(() => null);
      retryable = Boolean(
        error && typeof error === 'object' && 'name' in error && error.name === CONCURRENT_REQUEST,
      );
    } else {
      await response.body?.cancel().catch(() => {});
    }

    if (!retryable || attempt === MAX_ATTEMPTS - 1) {
      throw new EmailDeliveryError(`http_${response.status}`, retryable);
    }

    // Retry transient failures with bounded backoff.
    await setTimeout(1000 * 2 ** attempt);
  }
}

export function sendPasswordResetEmail(email: AuthEmail): Promise<void> {
  return deliver('password-reset', email);
}

export function sendFirstPasswordEmail(
  email: AuthEmail & { legacyInvitation: boolean },
): Promise<void> {
  return deliver('first-password', email, email.legacyInvitation);
}

export function sendVerificationEmail(email: AuthEmail): Promise<void> {
  return deliver('verification', email);
}
