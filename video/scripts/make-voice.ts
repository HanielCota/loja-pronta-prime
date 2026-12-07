import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NARRATION } from '../src/timeline';
import { readLimitedBody } from '../../src/lib/request-body';

/**
 * Generate one narration track per scene in public/voice and transcribe it into word timestamps
 * in src/voice.json so captions follow the audio. The script skips complete tracks by default.
 *
 *   bun scripts/make-voice.ts            (generate missing tracks)
 *   bun scripts/make-voice.ts --force    (regenerate every track)
 */

const MODEL = 'gpt-4o-mini-tts';
const VOICE = 'coral';
const REQUEST_TIMEOUT_MS = 120_000;
const MAX_AUDIO_BYTES = 25_000_000;
const MAX_TIMING_BYTES = 1_000_000;
const INSTRUCTIONS =
  'Fale em português do Brasil, com sotaque brasileiro natural. Tom acolhedor, confiante e animado, ' +
  'como uma amiga explicando algo simples num vídeo de apresentação. Ritmo natural e fluido, um ' +
  'pouco mais rápido que uma conversa calma, com pausas bem curtas. Sem exagero e sem soar como locutor.';

const root = join(import.meta.dir, '..');
const folder = join(root, 'public', 'voice');
const timingFile = join(root, 'src', 'voice.json');
const force = process.argv.includes('--force');

function apiKey(): string {
  if (process.env.OPENAI_API_KEY) {
    return process.env.OPENAI_API_KEY;
  }

  const env = join(root, '..', '.env.local');
  const line = existsSync(env)
    ? readFileSync(env, 'utf8')
        .split('\n')
        .find((entry) => entry.startsWith('OPENAI_API_KEY='))
    : undefined;
  const key = line?.slice('OPENAI_API_KEY='.length).trim();
  if (!key) {
    throw new Error('Set OPENAI_API_KEY in the environment or the root .env.local.');
  }

  return key;
}

async function speak(input: string, headers: HeadersInit): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      voice: VOICE,
      input,
      instructions: INSTRUCTIONS,
      response_format: 'wav',
    }),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Speech generation failed (HTTP ${response.status}).`);
  }

  return readLimitedBody(response, MAX_AUDIO_BYTES);
}

type Word = { word: string; start: number; end: number };

/**
 * Compress 16-bit PCM narration and normalize the peak to -1 dB.
 */
export function polishNarration(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57415645) {
    throw new Error('Invalid WAV header');
  }

  let offset = 12;
  let rate = 0;
  let channels = 0;
  while (offset + 8 <= bytes.length) {
    const id = String.fromCharCode(...bytes.slice(offset, offset + 4));
    let size = view.getUint32(offset + 4, true);
    if (id === 'fmt ') {
      if (
        size < 16 ||
        offset + 8 + size > bytes.length ||
        view.getUint16(offset + 8, true) !== 1 ||
        view.getUint16(offset + 22, true) !== 16
      ) {
        throw new Error('Expected 16-bit PCM WAV format');
      }

      channels = view.getUint16(offset + 10, true);
      rate = view.getUint32(offset + 12, true);
    }

    if (id === 'data') {
      // Streaming WAV can use an unknown data size. In that case use the remaining bytes.
      if (size === 0xffffffff) {
        size = bytes.length - offset - 8;
      }

      if (
        !channels ||
        !rate ||
        !size ||
        size % (channels * 2) !== 0 ||
        offset + 8 + size > bytes.length
      ) {
        throw new Error('Invalid PCM audio data');
      }

      const count = Math.floor(size / 2);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        samples[i] = view.getInt16(offset + 8 + i * 2, true) / 32768;
      }

      const attack = Math.exp(-1 / (0.005 * rate * channels));
      const release = Math.exp(-1 / (0.08 * rate * channels));
      const threshold = 10 ** (-24 / 20);
      let envelope = 0;
      let peak = 0;
      for (let i = 0; i < count; i++) {
        const level = Math.abs(samples[i]!);
        envelope =
          level > envelope
            ? attack * envelope + (1 - attack) * level
            : release * envelope + (1 - release) * level;
        // Apply a 3:1 compression ratio above -24 dB.
        const gain =
          envelope > threshold ? (threshold * (envelope / threshold) ** (1 / 3)) / envelope : 1;
        samples[i]! *= gain;
        peak = Math.max(peak, Math.abs(samples[i]!));
      }
      const makeup = peak > 0 ? 10 ** (-1 / 20) / peak : 1;
      for (let i = 0; i < count; i++) {
        const value = Math.max(-1, Math.min(1, samples[i]! * makeup));
        view.setInt16(offset + 8 + i * 2, Math.round(value * 32767), true);
      }
      view.setUint32(offset + 4, count * 2, true);
      view.setUint32(4, offset + count * 2, true);
      return bytes.subarray(0, offset + 8 + count * 2);
    }

    offset += 8 + size + (size % 2);
  }
  throw new Error('WAV data chunk is missing');
}

async function words(audio: Uint8Array<ArrayBuffer>, headers: HeadersInit) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/wav' }), 'speech.wav');
  form.append('model', 'whisper-1');
  form.append('language', 'pt');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers,
    body: form,
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Transcription failed (HTTP ${response.status}).`);
  }

  const bytes = await readLimitedBody(response, MAX_TIMING_BYTES);
  return parseNarrationTiming(JSON.parse(new TextDecoder().decode(bytes)));
}

export function parseNarrationTiming(value: unknown): { words: Word[]; duration: number } {
  const result = value as { words?: Word[]; duration?: number } | null;
  const duration = result?.duration;
  const timings = result?.words ?? [];
  if (
    typeof duration !== 'number' ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !Array.isArray(timings)
  ) {
    throw new Error('Invalid transcription duration or word timestamps');
  }

  for (const timing of timings) {
    if (
      !timing ||
      typeof timing.word !== 'string' ||
      !Number.isFinite(timing.start) ||
      !Number.isFinite(timing.end) ||
      timing.start < 0 ||
      timing.end < timing.start
    ) {
      throw new Error('Invalid transcription word timestamp');
    }
  }

  return { words: timings, duration };
}

/**
 * Map captions proportionally to spoken timestamps because transcription can split words
 * differently, for example by treating each letter of an acronym as a word.
 */
function align(text: string, spoken: Word[], duration: number) {
  const shown = text.split(' ');
  if (spoken.length === 0) {
    return shown.map((word, index) => ({
      word,
      start: (index / shown.length) * duration,
      end: ((index + 1) / shown.length) * duration,
    }));
  }
  return shown.map((word, index) => {
    const from = spoken[Math.floor((index / shown.length) * spoken.length)]!;
    const to = spoken[Math.max(0, Math.ceil(((index + 1) / shown.length) * spoken.length) - 1)]!;
    return { word, start: from.start, end: to.end };
  });
}

if (import.meta.main) {
  const headers = { Authorization: `Bearer ${apiKey()}` };
  mkdirSync(folder, { recursive: true });
  const timing: Record<string, { duration: number; words: Word[] }> = existsSync(timingFile)
    ? JSON.parse(readFileSync(timingFile, 'utf8'))
    : {};
  for (const line of NARRATION) {
    const file = join(folder, `${line.scene}.wav`);
    if (!force && existsSync(file) && timing[line.scene]) {
      continue;
    }

    const speech = 'speech' in line ? line.speech : line.text;
    const narration = polishNarration(await speak(speech, headers));
    const heard = await words(narration, headers);
    timing[line.scene] = {
      duration: heard.duration,
      words: align(line.text, heard.words, heard.duration),
    };
    writeFileSync(file, narration);
    writeFileSync(timingFile, `${JSON.stringify(timing, null, 2)}\n`);
    console.log(`${line.scene}: ${heard.duration.toFixed(2)}s`);
  }
}
