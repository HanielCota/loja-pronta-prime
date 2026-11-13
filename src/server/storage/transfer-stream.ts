import { TRANSFER_IDLE_TIMEOUT_MS } from './timeouts';

/**
 * Limita cada espera por bytes do bucket. O tempo em que o navegador ainda não pediu mais dados
 * (contrapressão) não conta: um vídeo pausado não é transferência travada.
 */
export function streamStorageTransfer(
  source: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  idleTimeoutMs = TRANSFER_IDLE_TIMEOUT_MS,
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: () => void;

  function finish() {
    finished = true;
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    reader.releaseLock();
  }

  function cancel(reason: unknown) {
    const pending = reader.cancel(reason);
    finish();
    return pending;
  }

  function fail(controller: ReadableStreamDefaultController<Uint8Array>, reason: unknown) {
    controller.error(reason);
    void cancel(reason).catch(() => {});
  }

  return new ReadableStream(
    {
      start(controller) {
        abort = () => fail(controller, signal.reason);
        if (signal.aborted) {
          abort();
          return;
        }

        signal.addEventListener('abort', abort, { once: true });
      },
      async pull(controller) {
        timer = setTimeout(() => {
          console.warn('[storage] Transfer timed out waiting for bytes.', { idleTimeoutMs });
          fail(
            controller,
            new DOMException('Storage transfer stopped delivering bytes', 'TimeoutError'),
          );
        }, idleTimeoutMs);
        try {
          while (!finished) {
            const { value, done } = await reader.read();
            if (finished) {
              return;
            }

            if (done) {
              controller.close();
              finish();
              return;
            }

            if (value.byteLength > 0) {
              controller.enqueue(value);
              return;
            }
          }
        } catch (error) {
          if (!finished) {
            fail(controller, error);
          }
        } finally {
          clearTimeout(timer);
        }
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
}
