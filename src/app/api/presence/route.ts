import { asRecord } from '@/lib/as-record';
import { NextResponse } from 'next/server';
import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { recordPresence } from '@/features/presence/server/record';
import { visitForRoute } from '@/features/staff/server/impersonation';
import { readLimitedBody, RequestBodyTooLargeError } from '@/lib/request-body';
import { hasTrustedOrigin } from '@/server/request/origin';
import { countMemoryAttempt, type MemoryAttempt } from '@/lib/rate-limit-memory';
import { databaseErrorMetadata } from '@/server/db/error';
import { errorMetadata } from '@/lib/error-metadata';

const MAX_BYTES = 4 * 1024;
const BODY_TIMEOUT_MS = 5_000;
const WINDOW_SECONDS = 60;
const MAX_REPORTS_PER_WINDOW = 60;
const MAX_ACCOUNTS = 10_000;
const reportsByAccount = new Map<string, MemoryAttempt>();

const noStore = { 'Cache-Control': 'no-store' };
const statusByResult = { accepted: 204, invalid: 400, unauthorized: 401 } as const;

/**
 * Accept heartbeats on a separate route so they are distinguishable from page form submissions.
 */
export async function POST(request: Request) {
  if (!hasTrustedOrigin(request)) {
    return new NextResponse(null, { status: 403, headers: noStore });
  }

  try {
    const session = await getActiveSession();
    if (!session || needsFirstPassword(session.user)) {
      return new NextResponse(null, { status: 401, headers: noStore });
    }

    if ((await visitForRoute('recordPresence')).status !== 'student') {
      return new NextResponse(null, { status: 204, headers: noStore });
    }

    const attempts = countMemoryAttempt(
      reportsByAccount,
      session.user.id,
      WINDOW_SECONDS,
      MAX_ACCOUNTS,
      Date.now(),
    );
    if (attempts > MAX_REPORTS_PER_WINDOW) {
      return new NextResponse(null, { status: 429, headers: noStore });
    }

    let body: Record<string, unknown>;
    const timeout = AbortSignal.timeout(BODY_TIMEOUT_MS);
    const signal = AbortSignal.any([request.signal, timeout]);
    try {
      const bytes = await readLimitedBody(request, MAX_BYTES, signal);
      // Corpo que não é objeto (ex.: `null` ou um número) fica sem caminho nem aparelho.
      body = asRecord(
        JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown,
      );
    } catch (error) {
      if (timeout.aborted && error === timeout.reason) {
        return new NextResponse(null, { status: 408, headers: noStore });
      }

      const status = error instanceof RequestBodyTooLargeError ? 413 : 400;
      return new NextResponse(null, { status, headers: noStore });
    }

    const result = await recordPresence({
      userId: session.user.id,
      sessionId: session.session.id,
      path: body.path,
      device: body.device,
      userAgent: request.headers.get('user-agent'),
    });
    return new NextResponse(null, { status: statusByResult[result], headers: noStore });
  } catch (error) {
    console.error('[presence] Could not record heartbeat.', {
      errorKind: errorMetadata(error).kind,
      ...databaseErrorMetadata(error),
    });
    return new NextResponse(null, { status: 503, headers: noStore });
  }
}
