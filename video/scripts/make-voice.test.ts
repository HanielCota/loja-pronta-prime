import { expect, test } from 'bun:test';
import { parseNarrationTiming, polishNarration } from './make-voice';

function sampleWav() {
  const bytes = new Uint8Array(48);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x52494646);
  view.setUint32(4, 40, true);
  view.setUint32(8, 0x57415645);
  view.setUint32(12, 0x666d7420);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24000, true);
  view.setUint32(28, 48000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x64617461);
  view.setUint32(40, 0xffffffff, true);
  view.setInt16(44, 256, true);
  view.setInt16(46, -512, true);
  return bytes;
}

test('normalizes streaming PCM and rejects truncated or non-PCM audio', () => {
  const valid = polishNarration(sampleWav());
  expect(valid.byteLength).toBe(48);
  expect(new DataView(valid.buffer).getUint32(40, true)).toBe(4);
  expect(() => polishNarration(sampleWav().subarray(0, 47))).toThrow('Invalid PCM audio data');

  const wrongFormat = sampleWav();
  new DataView(wrongFormat.buffer).setUint16(34, 8, true);
  expect(() => polishNarration(wrongFormat)).toThrow('Expected 16-bit PCM WAV format');
});

test('requires finite and ordered transcription timestamps', () => {
  expect(parseNarrationTiming({ duration: 1.5 })).toEqual({ duration: 1.5, words: [] });
  expect(() => parseNarrationTiming({ duration: NaN })).toThrow('Invalid transcription duration');
  expect(() => parseNarrationTiming({ duration: 1, words: [null] })).toThrow(
    'Invalid transcription word',
  );
  expect(() =>
    parseNarrationTiming({ duration: 1, words: [{ word: 'Olá', start: 0.9, end: 0.1 }] }),
  ).toThrow('Invalid transcription word');
});
