import { APIError } from 'openai';

/**
 * A failed AI operation with billing information for quota reconciliation.
 */
export class AiUnavailableError extends Error {
  /**
   * A timeout or interrupted connection can happen after the provider accepted the image request.
   * Release the quota only when the operation knows that billing was impossible.
   */
  readonly mayHaveBilled: boolean;

  constructor(message: string, options?: { cause?: unknown; mayHaveBilled?: boolean }) {
    super(message, options);
    this.name = 'AiUnavailableError';
    this.mayHaveBilled = options?.mayHaveBilled ?? false;
  }
}

/** Identify a refusal returned by the provider rather than a local or transport failure. */
export function rejectedByApi(error: unknown): boolean {
  return error instanceof APIError && typeof error.status === 'number';
}
