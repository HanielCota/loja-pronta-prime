import { createHmac, timingSafeEqual } from 'node:crypto';

/** O SellBridge recusa nada além disso; aviso mais velho pode ser uma cópia reenviada. */
export const SIGNATURE_TOLERANCE_IN_SECONDS = 300;

export type SignatureCheck =
  { ok: true } | { ok: false; reason: 'missing_headers' | 'stale_timestamp' | 'bad_signature' };

export function signSellBridgeEvent(input: {
  secret: string;
  eventId: string;
  timestamp: string;
  rawBody: string;
}): string {
  const digest = createHmac('sha256', input.secret)
    .update(`${input.eventId}.${input.timestamp}.${input.rawBody}`)
    .digest('hex');
  return `v1=${digest}`;
}

/** Confere o aviso como o contrato pede: HMAC do id, da hora e do corpo cru, em tempo constante. */
export function verifySellBridgeSignature(input: {
  secret: string;
  eventId: string | null;
  timestamp: string | null;
  signature: string | null;
  rawBody: string;
  nowInSeconds: number;
}): SignatureCheck {
  const { eventId, timestamp, signature } = input;
  if (eventId === null || timestamp === null || signature === null) {
    return { ok: false, reason: 'missing_headers' };
  }

  if (/^\d{1,12}$/.test(timestamp) === false) return { ok: false, reason: 'stale_timestamp' };
  const sentAt = Number(timestamp);
  if (Math.abs(input.nowInSeconds - sentAt) > SIGNATURE_TOLERANCE_IN_SECONDS) {
    return { ok: false, reason: 'stale_timestamp' };
  }

  const expected = Buffer.from(
    signSellBridgeEvent({ secret: input.secret, eventId, timestamp, rawBody: input.rawBody }),
  );
  const received = Buffer.from(signature);
  if (received.length !== expected.length || timingSafeEqual(received, expected) === false) {
    return { ok: false, reason: 'bad_signature' };
  }

  return { ok: true };
}
