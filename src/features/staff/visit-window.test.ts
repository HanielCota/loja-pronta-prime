import { describe, expect, test } from 'bun:test';
import { isVisitOver, VISIT_SESSION_SECONDS, visitEndsAt } from './visit-window';

const start = new Date('2026-10-27T12:00:00Z');

describe('staff visit window', () => {
  test('expires one hour after session creation', () => {
    expect(visitEndsAt(start).toISOString()).toBe('2026-10-27T13:00:00.000Z');
    expect(isVisitOver(start, new Date('2026-10-27T12:59:59Z'))).toBe(false);
    expect(isVisitOver(start, new Date('2026-10-27T13:00:00Z'))).toBe(true);
  });

  test('ends the visit when the start, clock or calculated deadline is invalid', () => {
    const invalid = new Date(NaN);
    expect(isVisitOver(invalid, start)).toBe(true);
    expect(isVisitOver(start, invalid)).toBe(true);
    expect(isVisitOver(new Date(8_640_000_000_000_000), start)).toBe(true);
  });

  test('allows staff to restore their session after the visit expires', () => {
    expect(VISIT_SESSION_SECONDS).toBeGreaterThan(60 * 60);
  });
});
