/** Stop reading when a body exceeds the server's memory budget for the request. */
export class RequestBodyTooLargeError extends Error {}

/** Enforce the byte limit even when Content-Length is missing or inaccurate. */
export async function readLimitedBody(
  request: Request | Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError('Invalid body size limit');
  }

  const length = request.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > maxBytes) {
    void request.body?.cancel().catch(() => {});
    throw new RequestBodyTooLargeError();
  }
  const reader = request.body?.getReader();
  if (!reader) {
    signal?.throwIfAborted();
    return new Uint8Array();
  }

  // Grow one buffer up to the cap to avoid retaining a separate object for each small chunk.
  let body = new Uint8Array(Math.min(maxBytes, 64 * 1024));
  let received = 0;
  const cancel = () => void reader.cancel().catch(() => {});
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    if (signal?.aborted) {
      cancel();
      signal.throwIfAborted();
    }

    while (true) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) {
        break;
      }

      received += value.byteLength;
      if (received > maxBytes) {
        cancel();
        throw new RequestBodyTooLargeError();
      }

      if (received > body.byteLength) {
        const grown = new Uint8Array(Math.min(maxBytes, Math.max(received, body.byteLength * 2)));
        grown.set(body.subarray(0, received - value.byteLength));
        body = grown;
      }

      body.set(value, received - value.byteLength);
    }
  } finally {
    signal?.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
  return body.subarray(0, received);
}

/** Limit the entire multipart body before parsing, including its form fields. */
export async function readLimitedFormData(
  request: Request,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<FormData> {
  const contentType = request.headers.get('content-type');
  if (!contentType || !/^multipart\/form-data\s*;/i.test(contentType)) {
    throw new TypeError('Invalid multipart form');
  }
  const bytes = await readLimitedBody(request, maxBytes, signal);
  const form = await new Response(bytes, {
    headers: { 'content-type': contentType },
  }).formData();
  signal?.throwIfAborted();
  return form;
}
