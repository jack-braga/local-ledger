import { describe, expect, it } from 'vitest';
import {
  DATE_PRESETS,
  describeDateRange,
  isSingleWholeMonth,
  matchDatePreset,
  monthsRange,
  presetDateRange,
  shiftWholeMonth,
} from './datePresets';
import { toDateInputValue } from '@/lib/dates';

const NOW = new Date(2026, 11, 10, 15, 30); // 10 Dec 2026, afternoon

/** Range as civil days for readable assertions. */
const days = (r: { start: Date; end: Date }) => [toDateInputValue(r.start), toDateInputValue(r.end)];

describe('presetDateRange', () => {
  it.each([
    ['thisMonth', ['2026-12-01', '2026-12-31']],
    ['lastMonth', ['2026-11-01', '2026-11-30']],
    ['last3Months', ['2026-10-01', '2026-12-31']],
    ['last6Months', ['2026-07-01', '2026-12-31']],
    ['last12Months', ['2026-01-01', '2026-12-31']],
    ['thisYear', ['2026-01-01', '2026-12-31']],
    ['lastYear', ['2025-01-01', '2025-12-31']],
    ['last7Days', ['2026-12-04', '2026-12-10']],
    ['last30Days', ['2026-11-11', '2026-12-10']],
    ['last90Days', ['2026-09-12', '2026-12-10']],
  ] as const)('%s → %j', (id, expected) => {
    expect(days(presetDateRange(id, NOW))).toEqual(expected);
  });

  it('spans the whole start and end days', () => {
    const { start, end } = presetDateRange('thisMonth', NOW);
    expect([start.getHours(), start.getMinutes()]).toEqual([0, 0]);
    expect([end.getHours(), end.getMinutes(), end.getSeconds()]).toEqual([23, 59, 59]);
  });

  it('crosses a year boundary for month presets in January', () => {
    expect(days(presetDateRange('last3Months', new Date(2027, 0, 5)))).toEqual(['2026-11-01', '2027-01-31']);
    expect(days(presetDateRange('lastMonth', new Date(2027, 0, 5)))).toEqual(['2026-12-01', '2026-12-31']);
  });
});

describe('matchDatePreset', () => {
  it('recognises every preset it produces', () => {
    for (const { id } of DATE_PRESETS) {
      const { start, end } = presetDateRange(id, NOW);
      // thisMonth/last12Months/thisYear can coincide (e.g. in December last12Months === thisYear).
      const matched = matchDatePreset(start, end, NOW);
      expect(matched && days(presetDateRange(matched, NOW))).toEqual(days({ start, end }));
    }
  });

  it('returns null for custom or open ranges', () => {
    expect(matchDatePreset(new Date(2026, 11, 3), new Date(2026, 11, 9), NOW)).toBeNull();
    expect(matchDatePreset(null, new Date(2026, 11, 9), NOW)).toBeNull();
  });
});

describe('isSingleWholeMonth / shiftWholeMonth / monthsRange', () => {
  it('detects exactly one calendar month', () => {
    const nov = monthsRange(new Date(2026, 10, 20), new Date(2026, 10, 20));
    expect(isSingleWholeMonth(nov.start, nov.end)).toBe(true);
    expect(isSingleWholeMonth(nov.start, new Date(2026, 10, 29))).toBe(false);
    const two = monthsRange(new Date(2026, 9, 1), new Date(2026, 10, 1));
    expect(isSingleWholeMonth(two.start, two.end)).toBe(false);
    expect(isSingleWholeMonth(null, null)).toBe(false);
  });

  it('steps whole months across year boundaries', () => {
    expect(days(shiftWholeMonth(new Date(2026, 11, 1), 1))).toEqual(['2027-01-01', '2027-01-31']);
    expect(days(shiftWholeMonth(new Date(2026, 2, 31), -1))).toEqual(['2026-02-01', '2026-02-28']);
  });
});

describe('describeDateRange', () => {
  it('names presets, whole months and custom ranges', () => {
    expect(describeDateRange(null, null, NOW)).toBe('All time');
    const thisMonth = presetDateRange('thisMonth', NOW);
    expect(describeDateRange(thisMonth.start, thisMonth.end, NOW)).toBe('This month');
    const sep = monthsRange(new Date(2026, 8, 1), new Date(2026, 8, 1));
    expect(describeDateRange(sep.start, sep.end, NOW)).toBe('September 2026');
    expect(describeDateRange(new Date(2026, 10, 3), new Date(2026, 11, 9), NOW)).toBe('3 Nov 2026 – 9 Dec 2026');
    expect(describeDateRange(new Date(2026, 10, 3), null, NOW)).toBe('From 3 Nov 2026');
    expect(describeDateRange(null, new Date(2026, 10, 3), NOW)).toBe('Up to 3 Nov 2026');
  });
});
