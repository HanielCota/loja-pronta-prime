import { after, NextResponse } from 'next/server';
import { parseSellBridgeEvent } from '@/features/automatic-store/events';
import { verifySellBridgeSignature } from '@/features/automatic-store/webhook-signature';
import { applySellBridgeEvent } from '@/features/automatic-store/server/apply-event';
import { startAutomaticSetup } from '@/features/automatic-store/server/flow';
import { readLimitedBody, RequestBodyTooLargeError } from '@/lib/request-body';
import { eventFailure } from '@/features/automatic-store/failure-report';
import { reportFlowFailure } from '@/features/automatic-store/server/report-failure';

const EVENTS_PATH = '/api/sellbridge/events';

function reportRefusedEvent(code: 'signature' | 'invalid_event' | 'not_saved') {
  return reportFlowFailure({ failure: 'event', userId: null, code, path: EVENTS_PATH });
}

const MAX_EVENT_BYTES = 64_000;
const MIN_SECRET_LENGTH = 32;

/** Avisos assinados do SellBridge (contrato, seção 3). Responde rápido; a montagem roda depois. */
export async function POST(request: Request) {
  const secret = process.env.SELLBRIDGE_WEBHOOK_SECRET;
  if (secret === undefined || secret.length < MIN_SECRET_LENGTH) {
    return NextResponse.json({ error: 'Integração não configurada.' }, { status: 503 });
  }

  let rawBody: string;
  try {
    const bytes = await readLimitedBody(request, MAX_EVENT_BYTES, AbortSignal.timeout(5_000));
    rawBody = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error) {
    const status = error instanceof RequestBodyTooLargeError ? 413 : 400;
    await reportRefusedEvent('invalid_event');
    return NextResponse.json({ error: 'Aviso inválido.' }, { status });
  }

  const eventId = request.headers.get('sellbridge-event-id');
  const check = verifySellBridgeSignature({
    secret,
    eventId,
    timestamp: request.headers.get('sellbridge-timestamp'),
    signature: request.headers.get('sellbridge-signature'),
    rawBody,
    nowInSeconds: Math.floor(Date.now() / 1000),
  });
  if (check.ok === false || eventId === null) {
    console.warn('[sellbridge] Event refused.', { reason: check.ok ? 'missing_id' : check.reason });
    await reportRefusedEvent('signature');
    return NextResponse.json({ error: 'Aviso não autorizado.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    await reportRefusedEvent('invalid_event');
    return NextResponse.json({ error: 'Aviso inválido.' }, { status: 400 });
  }

  const parsed = parseSellBridgeEvent(body, eventId);
  if (parsed.kind === 'invalid') {
    console.warn('[sellbridge] Event refused.', { reason: 'invalid_event' });
    await reportRefusedEvent('invalid_event');
    return NextResponse.json({ error: 'Aviso inválido.' }, { status: 400 });
  }
  if (parsed.kind === 'unknown') {
    return NextResponse.json({ ok: true });
  }

  try {
    const { storeConnected, fresh } = await applySellBridgeEvent(parsed.event);
    const failure = fresh ? eventFailure(parsed.event) : null;
    if (failure !== null) {
      console.error('[sellbridge] Partner reported a failure.', failure);
      await reportFlowFailure({ ...failure, userId: parsed.event.subject, path: EVENTS_PATH });
    }
    if (storeConnected) {
      const subject = parsed.event.subject;
      after(() =>
        startAutomaticSetup(subject).catch((error: unknown) => {
          console.error('[sellbridge] Automatic setup could not start.', {
            errorKind: error instanceof Error ? error.name : typeof error,
          });
        }),
      );
    }
  } catch (error) {
    console.error('[sellbridge] Event could not be saved.', {
      type: parsed.event.type,
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    await reportRefusedEvent('not_saved');
    return NextResponse.json({ error: 'Tente de novo.' }, { status: 503 });
  }

  return NextResponse.json({ ok: true });
}
