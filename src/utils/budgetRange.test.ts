import { describe, expect, it } from 'vitest';
import {
  budgetMonthsForFilter,
  formatFilterRange,
  isDateFilterSnapped,
  monthsBack,
  rangeLabel,
  subMonths,
} from './budgetRange';

/** 10 Feb 2026 — close to a year boundary, so multi-month presets cross into 2025. */
const NOW = new Date(2026, 1, 10, 9, 30);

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

describe('budgetMonthsForFilter', () => {
  const earliest = new Date(2025, 6, 14); // first transaction: 14 Jul 2025

  it('uses the months a two-sided filter touches', () => {
    expect(budgetMonthsForFilter({ startDate: new Date(2025, 10, 15), endDate: new Date(2026, 0, 3) }, earliest, NOW)).toEqual({
      start: { year: 2025, month: 10 },
      end: { year: 2026, month: 0 },
    });
  });

  it('runs a start-only filter to the current month', () => {
    expect(budgetMonthsForFilter({ startDate: new Date(2025, 11, 1), endDate: null }, earliest, NOW)).toEqual({
      start: { year: 2025, month: 11 },
      end: { year: 2026, month: 1 },
    });
  });

  it('starts an end-only filter at the first month with data', () => {
    expect(budgetMonthsForFilter({ startDate: null, endDate: new Date(2025, 9, 31) }, earliest, NOW)).toEqual({
      start: { year: 2025, month: 6 },
      end: { year: 2025, month: 9 },
    });
  });

  it('treats "All time" as first month with data → current month', () => {
    expect(budgetMonthsForFilter({ startDate: null, endDate: null }, earliest, NOW)).toEqual({
      start: { year: 2025, month: 6 },
      end: { year: 2026, month: 1 },
    });
  });

  it('falls back to the current month with no data (or only future-dated data)', () => {
    const current = { year: 2026, month: 1 };
    expect(budgetMonthsForFilter({ startDate: null, endDate: null }, null, NOW)).toEqual({ start: current, end: current });
    expect(budgetMonthsForFilter({ startDate: null, endDate: null }, new Date(2027, 0, 1), NOW)).toEqual({ start: current, end: current });
  });
});
