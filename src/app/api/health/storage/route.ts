import { storage } from '@/server/storage';

export const dynamic = 'force-dynamic';

/** Cache each result briefly and share an in-progress check among concurrent requests. */
const CACHE_MS = 30_000;
const CHECK_TIMEOUT_MS = 5_000;
let cached: { ok: boolean; at: number } | undefined;
let pending: Promise<boolean> | undefined;

async function storageResponds(): Promise<boolean> {
  try {
    await storage().check(AbortSignal.timeout(CHECK_TIMEOUT_MS));
    return true;
  } catch (error) {
    // Report the HTTP status and error type without logging provider details.
    const metadata =
      typeof error === 'object' && error !== null && '$metadata' in error
        ? error.$metadata
        : undefined;
    const status =
      typeof metadata === 'object' && metadata !== null && 'httpStatusCode' in metadata
        ? metadata.httpStatusCode
        : undefined;
    console.error('[health] Storage check failed.', {
      errorKind: error instanceof Error ? error.name : typeof error,
      httpStatus: typeof status === 'number' && Number.isInteger(status) ? status : undefined,
    });
    return false;
  }
}

async function storageHealth(): Promise<boolean> {
  if (cached && Date.now() - cached.at < CACHE_MS) {
    return cached.ok;
  }

  pending ??= storageResponds()
    .then((ok) => {
      cached = { ok, at: Date.now() };
      return ok;
    })
    .finally(() => {
      pending = undefined;
    });
  return pending;
}

/** Storage monitoring is separate from the readiness probe that can restart the application. */
export async function GET() {
  const ok = await storageHealth();
  return Response.json(
    { ok },
    { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
