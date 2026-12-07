import { hasHealthyAssistantWorker } from '@/server/runtime-health';
import { databaseErrorMetadata } from '@/server/db/error';
import { errorMetadata } from '@/lib/error-metadata';

export const dynamic = 'force-dynamic';
const PROBE_TIMEOUT_MS = 4_000;
let pending: Promise<boolean> | undefined;

function checkReadiness(): Promise<boolean> {
  if (pending) {
    return pending;
  }

  const { promise, resolve } = Promise.withResolvers<boolean>();
  const timeout = setTimeout(() => {
    console.warn('[health] Database readiness probe timed out.');
    resolve(false);
  }, PROBE_TIMEOUT_MS);
  pending = promise;
  // Keep the existing probe shared until its database operation has settled.
  void hasHealthyAssistantWorker().then(
    (healthy) => {
      clearTimeout(timeout);
      pending = undefined;
      resolve(healthy);
    },
    (error: unknown) => {
      clearTimeout(timeout);
      pending = undefined;
      console.error('[health] Database readiness probe failed.', {
        errorKind: errorMetadata(error).kind,
        ...databaseErrorMetadata(error),
      });
      resolve(false);
    },
  );
  return promise;
}

export async function GET() {
  const ok = await checkReadiness();
  return Response.json(
    { ok },
    { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
