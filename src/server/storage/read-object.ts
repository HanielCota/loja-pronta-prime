import { readLimitedBody } from '@/lib/request-body';
import { storage, type StoredStream } from './index';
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
  signal.throwIfAborted();

  const { promise: opened, resolve, reject } = Promise.withResolvers<StoredStream | null>();
  const abortOpening = () => reject(signal.reason);
  signal.addEventListener('abort', abortOpening, { once: true });
  void (async () => {
    try {
      const stored = await storage().stream(key, undefined, signal);
      if (signal.aborted) {
        // O provedor pode devolver o corpo depois que quem chamou já desistiu de esperar.
        void stored?.body.cancel().catch(() => {});
        return;
      }

      resolve(stored);
    } catch (error) {
      reject(error);
    }
  })();
  const stored = await opened.finally(() => signal.removeEventListener('abort', abortOpening));
  if (!stored) {
    signal.throwIfAborted();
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
