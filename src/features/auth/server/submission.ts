import type { Submission, SubmissionResult } from '@conform-to/react';
import type { AuthErrorCode } from '../error-codes';

/** Submission feedback from authentication Server Actions. */
export type FormResult = SubmissionResult<string[]> | undefined;

// Keep password fields out of the Server Action response.
export const HIDDEN_FIELDS = ['password', 'currentPassword'];

/** Return the code used to display a refusal without echoing password fields. */
export function reject(
  submission: Pick<Submission<unknown>, 'reply'>,
  code: AuthErrorCode,
): FormResult {
  return submission.reply({ formErrors: [code], hideFields: HIDDEN_FIELDS });
}
