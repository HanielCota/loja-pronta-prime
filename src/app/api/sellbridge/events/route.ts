import { NextResponse } from 'next/server';
import { parseSellBridgeEvent, refusedEventCode } from '@/features/automatic-store/events';
import { verifySellBridgeSignature } from '@/features/automatic-store/webhook-signature';
import {
  applySellBridgeEvent,
  SetupReceiptPendingError,
} from '@/features/automatic-store/server/apply-event';
import { readLimitedBody, RequestBodyTooLargeError } from '@/lib/request-body';
import { eventFailure } from '@/features/automatic-store/failure-report';
import { reportFlowFailure } from '@/features/automatic-store/server/report-failure';

const EVENTS_PATH = '/api/sellbridge/events';

function reportRefusedEvent(code: string, userId: string | null = null) {
  return reportFlowFailure({ failure: 'event', userId, code, path: EVENTS_PATH });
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
  const deadline = AbortSignal.timeout(5_000);
  try {
    const bytes = await readLimitedBody(request, MAX_EVENT_BYTES, deadline);
    rawBody = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error) {
    const status = error instanceof RequestBodyTooLargeError ? 413 : deadline.aborted ? 503 : 400;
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
    // Avisos sem assinatura válida não pertencem à integração e não escrevem no banco.
    return NextResponse.json({ error: 'Aviso não autorizado.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    await reportRefusedEvent('invalid_event:json');
    return NextResponse.json({ error: 'Aviso inválido.' }, { status: 400 });
  }

  const parsed = parseSellBridgeEvent(body, eventId);
  if (parsed.kind === 'invalid') {
    // Tipo e nomes dos campos que não bateram com o contrato: mostra o que o SellBridge mudou.
    const code = refusedEventCode(parsed);
    console.warn('[sellbridge] Event refused.', { reason: code });
    await reportRefusedEvent(code, parsed.subject);
    return NextResponse.json({ error: 'Aviso inválido.' }, { status: 400 });
  }
  if (parsed.kind === 'unknown') {
    return NextResponse.json({ ok: true });
  }

  try {
    const { fresh } = await applySellBridgeEvent(parsed.event);
    const failure = fresh ? eventFailure(parsed.event) : null;
    if (failure !== null) {
      console.error('[sellbridge] Partner reported a failure.', failure);
      await reportFlowFailure({ ...failure, userId: parsed.event.subject, path: EVENTS_PATH });
    }
  } catch (error) {
    if (error instanceof SetupReceiptPendingError) {
      return NextResponse.json({ error: 'Tente de novo.' }, { status: 503 });
    }
    console.error('[sellbridge] Event could not be saved.', {
      type: parsed.event.type,
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    await reportRefusedEvent('not_saved');
    return NextResponse.json({ error: 'Tente de novo.' }, { status: 503 });
  }

  return NextResponse.json({ ok: true });
}
