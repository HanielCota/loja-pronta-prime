import { describe, expect, test } from 'bun:test';
import {
  describeLessonProgress,
  customMetricsPeriod,
  dailyScale,
  formatMetricsDates,
  describeRefundDelay,
  fillDays,
  formatPercent,
  percentOf,
  sllChannelReport,
  reportProductName,
  summarizePurchases,
  resolveMetricsPeriod,
} from './sll-metrics';

// 12/12/2026 às 13h em Brasília.
const now = new Date('2026-12-12T16:00:00Z');

test('combines the two SLL channels by transaction count and keeps other offers separate', () => {
  const rows = [
    { id: '8286737', purchases: 127, returned: 16, pending: 26, chargebacks: 1 },
    { id: '8383832', purchases: 16, returned: 1, pending: 1, chargebacks: 0 },
    { id: '7243352', purchases: 15, returned: 2, pending: 2, chargebacks: 0 },
    { id: null, purchases: 1, returned: 0, pending: 1, chargebacks: 0 },
  ].map((row) => ({ ...row, hasRequests: true }));
  const { channels, total } = sllChannelReport(rows);
  expect(channels.map(({ affected, rate }) => [affected, rate])).toEqual([
    [43, 33.9],
    [2, 12.5],
  ]);
  expect(total).toEqual({
    purchases: 143,
    affected: 45,
    pending: 27,
    returned: 17,
    chargebacks: 1,
    rate: 31.5,
  });
  expect(summarizePurchases(rows).purchases).toBe(159);
  expect(sllChannelReport([]).total.rate).toBeNull();
  expect(sllChannelReport([]).channels[0]?.hasRequests).toBe(false);
  expect(reportProductName('8383832', null)).toBe('Sistema Loja Lucrativa · Comercial');
  expect(reportProductName('7243982', null)).toBe('Loja Lucrativa + Bônus Exclusivos · Comercial');
  expect(reportProductName(null, '| SLL')).toBe('| SLL');
});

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

test('mostra a posição da aula mesmo antes do primeiro minuto', () => {
  expect(describeLessonProgress({ completed: false, seconds: 0 })).toBe('só abriu');
  for (const seconds of [30, 31, 45, 59]) {
    expect(describeLessonProgress({ completed: false, seconds })).toBe(
      'parou em ' + seconds + ' s',
    );
  }
  expect(describeLessonProgress({ completed: false, seconds: 60 })).toBe('parou em 1 min');
  expect(describeLessonProgress({ completed: true, seconds: 45 })).toBe('concluiu');
});
