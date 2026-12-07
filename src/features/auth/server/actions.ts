'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { parseWithZod } from '@conform-to/zod/v4';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { enqueuePasswordRecovery } from '@/server/auth/account-email-queue';
import { auth } from '@/server/auth/auth';
import { consumeAttempt, consumeAttempts } from '@/server/auth/rate-limit';
import { reportAuthError } from '@/server/auth/report-error';
import { completePasswordRecovery } from '@/server/auth/password-recovery';
import { isRetiredStudentPassword } from '@/server/auth/student-password';
import { getClientRateLimitIdentity } from '@/server/request/client-ip';
import { ENHANCED_SUBMIT_FIELD } from '@/lib/forms';
import { staffLandingPath } from '@/features/staff/server/staff-landing';
import { EMAIL_CONFIRMED_REASON } from '../login-reason';
import { loginSchema, recoverSchema, resetPasswordSchema } from '../schemas';
import { toAuthErrorCode } from './better-auth-errors';
import { resolvePostLoginPath } from './post-login';
import { needsFirstPassword } from './session';
import { HIDDEN_FIELDS, reject, type FormResult } from './submission';

export type LoginResult = { submission?: FormResult; redirectTo?: string } | undefined;
export type RecoverResult = { submission?: FormResult; sentTo?: string } | undefined;
export type ResetResult = { submission?: FormResult; completed?: boolean } | undefined;

/**
 * Apply the account-and-IP budget first, then the IP and account budgets.
 * With no known IP, the tightest budget applies to the whole account.
 */
async function canAttemptLogin(email: string): Promise<boolean> {
  const address = await getClientRateLimitIdentity();
  const exceeded = await consumeAttempts([
    ['loginPerEmailAndIp', address ? `${email} ${address}` : email],
    ['loginPerIp', address],
    ['loginPerEmail', email],
  ]);
  return exceeded === undefined;
}

export async function login(_state: LoginResult, formData: FormData): Promise<LoginResult> {
  return runAsStudent('login', async () => {
    const submission = parseWithZod(formData, { schema: loginSchema });
    if (submission.status !== 'success') {
      return { submission: submission.reply({ hideFields: HIDDEN_FIELDS }) };
    }

    const { email, password, next } = submission.value;

    if (!(await canAttemptLogin(email))) {
      return { submission: reject(submission, 'rate_limited') };
    }

    let mustChangePassword: boolean;
    let signedIn: Awaited<ReturnType<typeof auth.api.signInEmail>>['user'];
    try {
      const { user } = await auth.api.signInEmail({
        // Bring users back to sign-in after email confirmation and preserve their destination.
        body: {
          email,
          password,
          callbackURL: `/entrar?${new URLSearchParams({ motivo: EMAIL_CONFIRMED_REASON, ...(next ? { next } : {}) })}`,
        },
        headers: await headers(),
      });
      // Require a personal password for temporary credentials and legacy accounts missing the flag.
      mustChangePassword = needsFirstPassword(user);
      signedIn = user;
    } catch (error) {
      const code = toAuthErrorCode(error);
      if (code === 'unknown') reportAuthError('login', error);
      return { submission: reject(submission, code) };
    }

    // Allow successful sign-in even if the staff destination lookup fails.
    const staffPanelPath = await staffLandingPath(signedIn).catch((error: unknown) => {
      reportAuthError('staff landing page lookup after sign-in', error);
      return null;
    });
    const destination = resolvePostLoginPath(next, { mustChangePassword, staffPanelPath });
    // Enhanced forms show a confirmation before navigation. Native forms redirect directly.
    if (formData.get(ENHANCED_SUBMIT_FIELD)) return { redirectTo: destination };
    redirect(destination);
  });
}

export async function requestPasswordReset(
  _state: RecoverResult,
  formData: FormData,
): Promise<RecoverResult> {
  return runAsStudent('requestPasswordReset', async () => {
    const submission = parseWithZod(formData, { schema: recoverSchema });
    if (submission.status !== 'success') return { submission: submission.reply() };

    const { email } = submission.value;
    const next = submission.value.next;
    // Apply the IP budget first so a blocked request cannot consume the recipient's budget.
    // The email budgets limit repeated requests against the same inbox.
    const address = await getClientRateLimitIdentity();
    const exceeded = await consumeAttempts([
      ['recoverPerIp', address],
      ['recoverPerEmail', email],
      ['recoverPerEmailPerDay', email],
    ]);
    if (exceeded === 'recoverPerEmailPerDay') {
      return { submission: reject(submission, 'recover_daily_limit') };
    }
    if (exceeded) return { submission: reject(submission, 'rate_limited') };

    try {
      await enqueuePasswordRecovery(email, next);
    } catch (error) {
      reportAuthError('password recovery enqueue', error);
      return { submission: reject(submission, 'unknown') };
    }

    return { sentTo: email };
  });
}

export async function resetPassword(_state: ResetResult, formData: FormData): Promise<ResetResult> {
  return runAsStudent('resetPassword', async () => {
    const submission = parseWithZod(formData, { schema: resetPasswordSchema });
    if (submission.status !== 'success') {
      return { submission: submission.reply({ hideFields: HIDDEN_FIELDS }) };
    }

    const { password, token } = submission.value;
    if (isRetiredStudentPassword(password)) {
      return { submission: reject(submission, 'retired_password') };
    }

    // Limit attempts by address independently of the submitted token.
    const address = await getClientRateLimitIdentity();
    if (address && !(await consumeAttempt('resetPerIp', address))) {
      return { submission: reject(submission, 'rate_limited') };
    }

    try {
      if (!(await completePasswordRecovery(token, password))) {
        return { submission: reject(submission, 'reset_link_invalid') };
      }
    } catch (error) {
      reportAuthError('password reset', error);
      return { submission: reject(submission, 'unknown') };
    }

    return { completed: true };
  });
}
