import { NextResponse } from 'next/server';
import { env } from '@/config/env';
import { hasTrustedOrigin } from '@/server/request/origin';
import { canTranscribeBrandSpeech, requireBrandAction } from '@/features/brand/server/brand';
import { transcribeSpeech } from '@/features/brand/logo-studio/server/transcribe';
import { visitForRoute } from '@/features/staff/server/impersonation';
import { consumeAttempts } from '@/server/auth/rate-limit';
import { readLimitedFormData, RequestBodyTooLargeError } from '@/lib/request-body';
import { AiUnavailableError } from '@/server/ai/errors';

const MAX_AUDIO_BYTES = 3 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_AUDIO_BYTES + 20_000;
const UPLOAD_TIMEOUT_MS = 15_000;
const AUDIO_EXTENSIONS = new Map([
  ['audio/webm', 'webm'],
  ['audio/mp4', 'mp4'],
  ['audio/ogg', 'ogg'],
]);
const TRANSCRIPTION_ERROR = 'Não consegui transcrever agora. Tente de novo ou escreva.';
const noStore = { 'Cache-Control': 'no-store' };

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

export async function POST(request: Request) {
  // Reject cross-origin submissions before consuming the student's allowance.
  if (!hasTrustedOrigin(request)) {
    return failure('Pedido inválido.', 403);
  }

  const visit = await visitForRoute('transcribeBrandSpeech');
  if (visit.status === 'over' || visit.status === 'refused') {
    return failure(visit.message, 403);
  }

  const { userId, sessionId } = await requireBrandAction({ logo: true });
  if (!env.OPENAI_API_KEY) {
    return failure('Falar em vez de escrever: em breve.', 503);
  }

  const length = request.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > MAX_REQUEST_BYTES) {
    void request.body?.cancel().catch(() => {});
    return failure('A gravação ficou longa demais.', 413);
  }

  const limited = await consumeAttempts([
    ['speechPerUser', userId],
    ['speechPerUserPerDay', userId],
  ]);
  if (limited) {
    return failure('Você já usou o microfone várias vezes. Tente de novo mais tarde.', 429);
  }

  const timeout = AbortSignal.timeout(UPLOAD_TIMEOUT_MS);
  const uploadSignal = AbortSignal.any([request.signal, timeout]);
  let audio: FormDataEntryValue | undefined;
  try {
    const form = await readLimitedFormData(request, MAX_REQUEST_BYTES, uploadSignal);
    const files = form.getAll('audio');
    if (files.length === 1) {
      [audio] = files;
    }
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return failure('A gravação ficou longa demais.', 413);
    }

    if (timeout.aborted && error === timeout.reason) {
      return failure('Demorou para receber a gravação. Tente de novo.', 408);
    }

    return failure('Não consegui receber a gravação. Tente de novo.', 400);
  }

  if (!(audio instanceof File) || !audio.size || audio.size > MAX_AUDIO_BYTES) {
    return failure('A gravação está vazia ou ficou longa demais. Tente de novo.', 400);
  }

  const type = audio.type.split(';', 1)[0]?.trim();
  const extension = type ? AUDIO_EXTENSIONS.get(type) : undefined;
  if (!extension) {
    return failure('Este formato de gravação não funciona aqui. Tente outro navegador.', 415);
  }

  try {
    if (request.signal.aborted || !(await canTranscribeBrandSpeech(userId, sessionId))) {
      return failure('Seu acesso mudou. Entre de novo para usar o microfone.', 403);
    }

    // Send a fixed filename so the provider does not receive the uploaded name.
    const recording = new File([audio], `recording.${extension}`, { type: audio.type });
    const text = await transcribeSpeech(recording, request.signal);
    if (!(await canTranscribeBrandSpeech(userId, sessionId))) {
      return failure('Seu acesso mudou. Entre de novo para usar o microfone.', 403);
    }

    if (!text) {
      return failure('Não ouvi nenhuma fala. Toque no microfone e tente de novo.', 422);
    }

    return NextResponse.json({ text }, { headers: noStore });
  } catch (error) {
    if (!request.signal.aborted && !(error instanceof AiUnavailableError)) {
      console.error('[speech] Could not complete the transcription request.', {
        errorKind: error instanceof Error ? error.name : typeof error,
      });
    }

    return failure(TRANSCRIPTION_ERROR, 503);
  }
}
