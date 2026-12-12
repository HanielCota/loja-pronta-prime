import { expect, test } from 'bun:test';
import { logoStatus } from './logo-status';
import { MAX_GENERATIONS } from './logo-studio/model';

const last = {
  logoImage: null,
  generations: MAX_GENERATIONS,
  hasSavedLogo: false,
  reserved: false,
  retryScheduled: false,
};

test('only a spent quota without a reusable image or active generation stops polling', () => {
  expect(logoStatus(last)).toBe('exhausted');
  expect(logoStatus({ ...last, reserved: true })).toBe('processing');
  expect(logoStatus({ ...last, retryScheduled: true, reserved: true })).toBe('exhausted');
  expect(logoStatus({ ...last, hasSavedLogo: true })).toBe('pending');
  expect(logoStatus({ ...last, logoImage: 'saved.png' })).toBe('ready');
  expect(logoStatus({ ...last, generations: null })).toBe('pending');
  expect(logoStatus({ ...last, generations: 0, retryScheduled: true, reserved: true })).toBe(
    'retry',
  );
});
