import { readLimitedBody } from '@/lib/request-body';
import { storage } from './index';
import { openStorageStream } from './open-stream';
import { REQUEST_TIMEOUT_MS } from './timeouts';

/** Read a nonempty object under an end-to-end byte and time budget. */
export async function readStorageObject(
  key: string,
  maxBytes: number,
  requestSignal?: AbortSignal,
) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new RangeError('Invalid storage object size limit');
  }

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = requestSignal ? AbortSignal.any([requestSignal, timeout]) : timeout;
  const stored = await openStorageStream(storage(), key, { signal, deadline: timeout });
  if (!stored) {
    return null;
  }

  if (
    stored.length !== undefined &&
    (!Number.isSafeInteger(stored.length) || stored.length <= 0 || stored.length > maxBytes)
  ) {
    void stored.body.cancel().catch(() => {});
    throw new Error('Invalid storage object length');
  }

  const bytes = await readLimitedBody(new Response(stored.body), stored.length ?? maxBytes, signal);
  if (!bytes.length || (stored.length !== undefined && bytes.length !== stored.length)) {
    throw new Error('Unexpected storage object length');
  }

  return bytes;
}
