'use server';

import { redirect } from 'next/navigation';
import { runAsStudent } from '@/features/staff/server/impersonation';
import { confirmAccountEmail } from '@/server/auth/email-verification';
import { EMAIL_VERIFICATION_TOKEN_PATTERN } from '@/server/auth/email-verification-token';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { reportAuthError } from '@/server/auth/report-error';
import { getClientRateLimitIdentity } from '@/server/request/client-ip';
import { emailVerificationResultHref } from '../links';
import { sanitizeRedirect } from '@/lib/redirect';

export async function submitEmailConfirmation(formData: FormData): Promise<void> {
  return runAsStudent('submitEmailConfirmation', async () => {
    const requestedNext = formData.get('next');
    const next = sanitizeRedirect(typeof requestedNext === 'string' ? requestedNext : undefined);
    const token = formData.get('token');
    if (typeof token !== 'string' || !EMAIL_VERIFICATION_TOKEN_PATTERN.test(token)) {
      redirect(emailVerificationResultHref(false, next));
    }

    let error: 'rate_limited' | 'unknown' | undefined;
    let confirmed = false;
    try {
      const address = await getClientRateLimitIdentity();
      if (address && !(await consumeAttempt('verifyEmailPerIp', address))) {
        error = 'rate_limited';
      } else {
        confirmed = await confirmAccountEmail(token);
      }
    } catch (cause) {
      reportAuthError('email confirmation', cause);
      error = 'unknown';
    }

    if (error) {
      redirect(
        `/confirmar-email?${new URLSearchParams({ token, error, ...(next ? { next } : {}) })}`,
      );
    }

    redirect(emailVerificationResultHref(confirmed, next));
  });
}
