import { storage } from '@/server/storage';
import { errorMetadata } from '@/lib/error-metadata';

export const dynamic = 'force-dynamic';

/** Cache each result briefly and share an in-progress check among concurrent requests. */
const CACHE_MS = 30_000;
const CHECK_TIMEOUT_MS = 5_000;
let cached: { ok: boolean; at: number } | undefined;
let pending: Promise<boolean> | undefined;

async function storageResponds(signal: AbortSignal): Promise<boolean> {
  try {
    await storage().check(signal);
    return true;
  } catch (error) {
    if (!signal.aborted) {
      const { kind, status } = errorMetadata(error);
      console.error('[health] Storage check failed.', { errorKind: kind, httpStatus: status });
    }

    return false;
  }
}

function storageHealth(): Promise<boolean> {
  if (pending) {
    return pending;
  }

  if (cached && performance.now() - cached.at < CACHE_MS) {
    return Promise.resolve(cached.ok);
  }

  const controller = new AbortController();
  const { promise, resolve } = Promise.withResolvers<boolean>();
  pending = promise;
  const finish = (ok: boolean) => {
    cached = { ok, at: performance.now() };
    resolve(ok);
  };
  const timeout = setTimeout(() => {
    controller.abort();
    console.warn('[health] Storage check timed out.');
    finish(false);
  }, CHECK_TIMEOUT_MS);
  // Mantém a checagem em andamento até o provedor responder, mesmo depois do prazo do HTTP.
  void storageResponds(controller.signal).then((ok) => {
    clearTimeout(timeout);
    if (!controller.signal.aborted) {
      finish(ok);
    }

    pending = undefined;
  });
  return promise;
}

/** Storage monitoring is separate from the readiness probe that can restart the application. */
export async function GET() {
  const ok = await storageHealth();
  return Response.json(
    { ok },
    { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
