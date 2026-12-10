import { describe, expect, it } from 'vitest';
import {
  deriveSeedFromFilter,
  formatFilterRange,
  isDateFilterSnapped,
  monthInputValue,
  monthsBack,
  parseMonthInput,
  presetRange,
  rangeLabel,
  subMonths,
} from './budgetRange';

/** 10 Feb 2026 — close to a year boundary, so multi-month presets cross into 2025. */
const NOW = new Date(2026, 1, 10, 9, 30);

describe('monthInputValue / parseMonthInput', () => {
  it('formats a 0-based month as yyyy-MM', () => {
    expect(monthInputValue({ year: 2026, month: 0 })).toBe('2026-01');
    expect(monthInputValue({ year: 2025, month: 11 })).toBe('2025-12');
  });

  it('parses yyyy-MM to a 0-based month', () => {
    expect(parseMonthInput('2026-01')).toEqual({ year: 2026, month: 0 });
    expect(parseMonthInput('2025-12')).toEqual({ year: 2025, month: 11 });
  });

  it.each(['', '2026', '2026-1', '26-01', '2026-01-01', 'Jan 2026', ' 2026-01'])('returns null for %j', value => {
    expect(parseMonthInput(value)).toBeNull();
  });

  it('round-trips', () => {
    for (let month = 0; month < 12; month++) {
      expect(parseMonthInput(monthInputValue({ year: 2026, month }))).toEqual({ year: 2026, month });
    }
  });
});

describe('monthsBack / subMonths', () => {
  it.each([
    [0, { year: 2026, month: 1 }],
    [1, { year: 2026, month: 0 }],
    [2, { year: 2025, month: 11 }],
    [13, { year: 2025, month: 0 }],
    [14, { year: 2024, month: 11 }],
    [25, { year: 2024, month: 0 }],
  ])('monthsBack(10 Feb 2026, %s) → %j', (n, expected) => {
    expect(monthsBack(NOW, n)).toEqual(expected);
  });

  it('subMonths agrees with monthsBack', () => {
    for (let n = 0; n < 30; n++) expect(subMonths({ year: 2026, month: 1 }, n)).toEqual(monthsBack(NOW, n));
  });
});

describe('presetRange', () => {
  it.each([
    ['thisMonth', { year: 2026, month: 1 }],
    ['3m', { year: 2025, month: 11 }],
    ['6m', { year: 2025, month: 8 }], // Sep 2025
    ['12m', { year: 2025, month: 2 }],
    ['thisYear', { year: 2026, month: 0 }],
  ] as const)('%s ends this month and starts %j', (preset, start) => {
    expect(presetRange(preset, NOW, '', '')).toEqual({ start, end: { year: 2026, month: 1 } });
  });

  it('custom uses the provided months', () => {
    expect(presetRange('custom', NOW, '2024-11', '2025-03')).toEqual({
      start: { year: 2024, month: 10 },
      end: { year: 2025, month: 2 },
    });
  });

  it('custom falls back to this month for invalid inputs', () => {
    expect(presetRange('custom', NOW, 'garbage', '')).toEqual({
      start: { year: 2026, month: 1 },
      end: { year: 2026, month: 1 },
    });
  });

  it('thisYear in January is a single month', () => {
    expect(presetRange('thisYear', new Date(2026, 0, 15), '', '')).toEqual({
      start: { year: 2026, month: 0 },
      end: { year: 2026, month: 0 },
    });
  });
});

describe('rangeLabel', () => {
  it.each([
    [[], 'No months selected'],
    [[{ year: 2026, month: 1 }], 'February 2026'],
    [
      [
        { year: 2025, month: 8 },
        { year: 2025, month: 9 },
        { year: 2026, month: 1 },
      ],
      'Sep 2025 – Feb 2026',
    ],
  ])('%j → %s', (months, expected) => {
    expect(rangeLabel(months)).toBe(expected);
  });
});

describe('deriveSeedFromFilter', () => {
  it('with no date filter, seeds "This month"', () => {
    expect(deriveSeedFromFilter({ startDate: null, endDate: null }, NOW)).toEqual({
      preset: 'thisMonth',
      customStart: '2026-02',
      customEnd: '2026-02',
    });
  });

  it('with both bounds, snaps to the containing months', () => {
    expect(deriveSeedFromFilter({ startDate: new Date(2025, 10, 15), endDate: new Date(2026, 0, 3) }, NOW)).toEqual({
      preset: 'custom',
      customStart: '2025-11',
      customEnd: '2026-01',
    });
  });

  it('with only a start, runs to the current month', () => {
    expect(deriveSeedFromFilter({ startDate: new Date(2025, 6, 20), endDate: null }, NOW)).toEqual({
      preset: 'custom',
      customStart: '2025-07',
      customEnd: '2026-02',
    });
  });

  it('with only an end, covers the 6 months up to it', () => {
    expect(deriveSeedFromFilter({ startDate: null, endDate: new Date(2025, 2, 31) }, NOW)).toEqual({
      preset: 'custom',
      customStart: '2024-10',
      customEnd: '2025-03',
    });
  });
});

describe('isDateFilterSnapped', () => {
  it.each([
    ['no filter', null, null, false],
    ['whole months', new Date(2025, 0, 1), new Date(2025, 2, 31), false],
    ['whole February (non-leap)', new Date(2025, 1, 1), new Date(2025, 1, 28), false],
    ['whole February (leap year)', new Date(2024, 1, 1), new Date(2024, 1, 29), false],
    ['28 Feb in a leap year is not month end', new Date(2024, 1, 1), new Date(2024, 1, 28), true],
    ['mid-month start', new Date(2025, 0, 2), new Date(2025, 2, 31), true],
    ['mid-month end', new Date(2025, 0, 1), new Date(2025, 2, 30), true],
    ['start only', new Date(2025, 0, 1), null, true],
    ['end only', null, new Date(2025, 0, 31), true],
  ])('%s → %s', (_label, startDate, endDate, expected) => {
    expect(isDateFilterSnapped({ startDate, endDate })).toBe(expected);
  });
});

describe('formatFilterRange', () => {
  it.each([
    [new Date(2025, 0, 5), new Date(2025, 2, 31), '5 Jan 2025 – 31 Mar 2025'],
    [new Date(2025, 0, 5), null, 'from 5 Jan 2025'],
    [null, new Date(2025, 2, 31), 'up to 31 Mar 2025'],
    [null, null, ''],
  ])('%s – %s → %j', (startDate, endDate, expected) => {
    expect(formatFilterRange({ startDate, endDate })).toBe(expected);
  });
});
