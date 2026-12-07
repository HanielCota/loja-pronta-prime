import type { Storage, StoredStream } from './index';
import { REQUEST_TIMEOUT_MS } from './timeouts';

/** Limita a abertura do objeto, mas mantém o sinal de quem chamou valendo durante a transferência. */
export async function openStorageStream(
  bucket: Pick<Storage, 'stream'>,
  key: string,
  {
    range,
    signal,
    deadline = AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  }: { range?: string | undefined; signal?: AbortSignal; deadline?: AbortSignal } = {},
) {
  signal?.throwIfAborted();
  deadline.throwIfAborted();

  const opening = new AbortController();
  const providerSignal = signal ? AbortSignal.any([signal, opening.signal]) : opening.signal;
  const { promise, resolve, reject } = Promise.withResolvers<StoredStream | null>();
  const abortOpening = () => opening.abort(deadline.reason);
  const rejectOpening = () => reject(providerSignal.reason);
  deadline.addEventListener('abort', abortOpening, { once: true });
  providerSignal.addEventListener('abort', rejectOpening, { once: true });

  void (async () => {
    try {
      const stored = await bucket.stream(key, range, providerSignal);
      if (providerSignal.aborted) {
        // Descarta o corpo que chegou depois que quem chamou já desistiu de esperar.
        void stored?.body.cancel().catch(() => {});
        return;
      }

      resolve(stored);
    } catch (error) {
      reject(error);
    }
  })();

  try {
    const stored = await promise;
    if (providerSignal.aborted) {
      void stored?.body.cancel().catch(() => {});
      providerSignal.throwIfAborted();
    }

    return stored;
  } finally {
    deadline.removeEventListener('abort', abortOpening);
    providerSignal.removeEventListener('abort', rejectOpening);
  }
}
