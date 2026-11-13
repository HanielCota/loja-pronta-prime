import { expect, test } from 'bun:test';
import { resolveVideoRange } from './byte-range';

test('resolves single ranges at the first byte and the exact end of the video', () => {
  expect(resolveVideoRange('bytes=0-0', 12)).toEqual({ start: 0, end: 0 });
  expect(resolveVideoRange('bytes=11-', 12)).toEqual({ start: 11, end: 11 });
  expect(resolveVideoRange('bytes=12-', 12)).toBeNull();
  expect(resolveVideoRange('bytes=5-4', 12)).toBeNull();
  expect(resolveVideoRange('bytes=-0', 12)).toBeNull();
});

test('clamps very large ends and suffixes without losing valid bytes', () => {
  const huge = '9'.repeat(320);
  expect(resolveVideoRange(`bytes=4-${huge}`, 12)).toEqual({ start: 4, end: 11 });
  expect(resolveVideoRange(`bytes=-${huge}`, 12)).toEqual({ start: 0, end: 11 });
  expect(resolveVideoRange(`bytes=${huge}-`, 12)).toBeNull();
  expect(resolveVideoRange('BYTES=-2', 12)).toEqual({ start: 10, end: 11 });
});

test('ignores unsupported and malformed byte ranges', () => {
  for (const range of ['bytes=-', 'bytes=0-1,3-4', 'items=0-1', 'bytes=1.5-2']) {
    expect(resolveVideoRange(range, 12)).toBeUndefined();
  }
});
