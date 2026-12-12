import { describe, expect, test } from 'bun:test';
import {
  customMetricsPeriod,
  dailyScale,
  formatMetricsDates,
  describeRefundDelay,
  fillDays,
  formatPercent,
  percentOf,
  resolveMetricsPeriod,
} from './sll-metrics';

// 12/12/2026 às 13h em Brasília.
const now = new Date('2026-12-12T16:00:00Z');

test('shows a single date once and includes both years across December', () => {
  expect(formatMetricsDates('2026-12-01', '2026-12-01')).toBe('1 de dezembro de 2026');
  const span = formatMetricsDates('2025-12-31', '2026-01-01');
  expect(span).toContain('2025');
  expect(span).toContain('2026');
});

test('daily chart uses whole transactions and a nonzero scale', () => {
  expect(dailyScale(0)).toEqual([1, 0]);
  expect(dailyScale(3)).toEqual([3, 2, 1, 0]);
  expect(dailyScale(11)).toEqual([12, 9, 6, 3, 0]);
});

test('includes the last calendar day in Brasília and caps today at now', () => {
  const period = customMetricsPeriod('2026-12-01', '2026-12-12', new Date('2027-01-01'));
  expect(period?.start.toISOString()).toBe('2026-12-01T03:00:00.000Z');
  expect(period?.end.toISOString()).toBe('2026-12-13T03:00:00.000Z');
  expect(period?.days).toHaveLength(12);
  expect(customMetricsPeriod('2026-12-12', '2026-12-12', now)?.end).toBe(now);
});

test('rejects invalid, reversed, future and oversized ranges before creating days', () => {
  for (const first of [undefined, ['2026-12-01'], '2026-02-30', '2026-12-12', '2020-01-01']) {
    expect(customMetricsPeriod(first, '2026-12-11', now)).toBeNull();
  }
  expect(customMetricsPeriod('2026-12-01', '2026-12-13', now)).toBeNull();
});

describe('resolveMetricsPeriod', () => {
  test('starts this month at midnight in Brasília by default', () => {
    const period = resolveMetricsPeriod(undefined, now);
    expect(period.key).toBe('mes');
    expect(period.start.toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(period.end).toBe(now);
    expect(period.days).toHaveLength(12);
    expect(period.days.at(-1)).toBe('2026-12-12');
  });

  test('ignores unknown values', () => {
    expect(resolveMetricsPeriod('ontem', now).key).toBe('mes');
  });

  test('uses the Brasília day near midnight UTC', () => {
    // 01/12 às 02h UTC ainda é 30/11 em Brasília.
    const period = resolveMetricsPeriod('mes', new Date('2026-12-01T02:00:00Z'));
    expect(period.days[0]).toBe('2026-11-01');
    expect(period.days).toHaveLength(30);
  });

  test('counts seven calendar days including today', () => {
    const period = resolveMetricsPeriod('7d', now);
    expect(period.days).toEqual([
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
    ]);
  });

  test('closes last month at the first midnight of this month', () => {
    const period = resolveMetricsPeriod('mes-passado', now);
    expect(period.start.toISOString()).toBe('2026-11-01T03:00:00.000Z');
    expect(period.end.toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(period.days).toHaveLength(30);
  });

  test('crosses the year for last month in January', () => {
    const period = resolveMetricsPeriod('mes-passado', new Date('2027-01-10T15:00:00Z'));
    expect(period.days[0]).toBe('2026-12-01');
    expect(period.days.at(-1)).toBe('2026-12-31');
  });
});

describe('percentOf', () => {
  test('rounds to one decimal place', () => {
    expect(percentOf(121, 160)).toBe(75.6);
    expect(percentOf(0, 19)).toBe(0);
  });

  test('has no percentage without a base', () => {
    expect(percentOf(0, 0)).toBeNull();
    expect(formatPercent(null)).toBe('—');
  });

  test('formats with a comma', () => {
    expect(formatPercent(75.6)).toBe('75,6%');
    expect(formatPercent(100)).toBe('100%');
  });
});

describe('fillDays', () => {
  test('puts zero on empty days and keeps the order', () => {
    expect(fillDays(['2026-12-01', '2026-12-02'], [{ day: '2026-12-02', count: 3 }])).toEqual([
      { day: '2026-12-01', count: 0 },
      { day: '2026-12-02', count: 3 },
    ]);
  });
});

describe('describeRefundDelay', () => {
  test('uses hours up to two days, then days', () => {
    expect(describeRefundDelay(null)).toBe('sem data');
    expect(describeRefundDelay(0)).toBe('menos de 1 hora');
    expect(describeRefundDelay(1)).toBe('1 hora');
    expect(describeRefundDelay(30)).toBe('30 horas');
    expect(describeRefundDelay(73)).toBe('3 dias');
  });
});
