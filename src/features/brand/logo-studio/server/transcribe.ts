import OpenAI, { APIError } from 'openai';
import { env } from '@/config/env';
import { AiUnavailableError } from '@/server/ai/errors';

/** The platform sends the audio for transcription without storing it. */
const TIMEOUT_MS = 60_000;
let client: OpenAI | undefined;

export async function transcribeSpeech(audio: File, signal: AbortSignal): Promise<string> {
  if (!env.OPENAI_API_KEY) {
    throw new AiUnavailableError('OPENAI_API_KEY is missing.');
  }

  signal.throwIfAborted();
  client ??= new OpenAI({ apiKey: env.OPENAI_API_KEY, timeout: TIMEOUT_MS, maxRetries: 0 });
  try {
    const result = await client.audio.transcriptions.create(
      { file: audio, model: 'gpt-transcribe', languages: ['pt'] },
      { signal },
    );
    return result.text.trim();
  } catch (error) {
    if (!signal.aborted) {
      console.error('[speech] OpenAI transcription failed.', {
        errorKind: error instanceof Error ? error.name : typeof error,
        status: error instanceof APIError ? error.status : undefined,
      });
    }

    throw new AiUnavailableError('Transcription failed.', { cause: error });
  }
}
