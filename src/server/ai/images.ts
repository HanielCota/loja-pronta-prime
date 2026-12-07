import OpenAI from 'openai';
import { env } from '@/config/env';
import { AiUnavailableError, rejectedByApi } from './errors';

/** Generate a square PNG from a prompt. */
export type ImageGenerator = (prompt: string) => Promise<Uint8Array>;

// Keep the square PNG contract used by the studio, downloads, and banner kit.
const OPENAI_IMAGE_MODEL = 'gpt-image-2.6-flare';
const SIZE = '1024x1024';
const QUALITY = 'medium';
const TIMEOUT_MS = 120_000;
// Uma segunda chamada pode cobrar em dobro depois de uma resposta incerta.
const MAX_RETRIES = 0;

let client: OpenAI | undefined;

function openAi(): OpenAI {
  if (!env.OPENAI_API_KEY) {
    throw new AiUnavailableError('OPENAI_API_KEY is missing.');
  }

  client ??= new OpenAI({
    apiKey: env.OPENAI_API_KEY,
    timeout: TIMEOUT_MS,
    maxRetries: MAX_RETRIES,
    logLevel: 'off',
  });
  return client;
}

export const openAiImage: ImageGenerator = async (prompt) => {
  const api = openAi();
  let response: OpenAI.ImagesResponse;
  try {
    response = await api.images.generate({
      model: OPENAI_IMAGE_MODEL,
      prompt,
      size: SIZE,
      quality: QUALITY,
      output_format: 'png',
      n: 1,
    });
  } catch (error) {
    throw new AiUnavailableError('OpenAI image generation failed.', {
      cause: error,
      mayHaveBilled: !rejectedByApi(error),
    });
  }
  const base64 = response.data?.[0]?.b64_json;
  if (!base64) {
    throw new AiUnavailableError('OpenAI returned no image.', { mayHaveBilled: true });
  }

  return new Uint8Array(Buffer.from(base64, 'base64'));
};
