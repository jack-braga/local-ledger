import { describe, it, expect } from 'vitest';
import {
  compareIsoDesc,
  dateInputValueToIso,
  formatDisplayDate,
  parseDateInputValue,
  toCanonicalIso,
  toDateInputValue,
  todayInputValue,
} from './dates';
import { isoDate } from '@/test/factories';

describe('test environment', () => {
  it('pins the timezone to Australia/Sydney (UTC+11 in January, UTC+10 in July)', () => {
    expect(new Date(2026, 0, 31).getTimezoneOffset()).toBe(-660);
    expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(-600);
  });
});

describe('toDateInputValue', () => {
  it('shows the local civil day of a stored local-midnight date, not the UTC day', () => {
    // Stored as the previous UTC day: "2025-01-30T13:00:00.000Z".
    const stored = isoDate('2025-01-31');
    expect(stored).toBe('2025-01-30T13:00:00.000Z');
    expect(toDateInputValue(stored)).toBe('2025-01-31');
  });

  it('accepts a Date object', () => {
    expect(toDateInputValue(new Date(2025, 11, 25, 23, 59))).toBe('2025-12-25');
  });

  it.each([
    ['empty string', ''],
    ['null', null],
    ['undefined', undefined],
    ['garbage', 'not a date'],
    ['invalid Date', new Date(NaN)],
  ])('returns "" for %s', (_label, value) => {
    expect(toDateInputValue(value)).toBe('');
  });
});

describe('parseDateInputValue', () => {
  it('parses yyyy-MM-dd as local midnight', () => {
    const d = parseDateInputValue('2025-01-31');
    expect(d).not.toBeNull();
    expect([d!.getFullYear(), d!.getMonth(), d!.getDate(), d!.getHours(), d!.getMinutes()]).toEqual([2025, 0, 31, 0, 0]);
  });

  it.each(['', '2025-1-31', '31/01/2025', '2025-02-30', '2025-13-01', '2025-01-31T00:00', 'abcd-ef-gh'])(
    'returns null for %j',
    value => {
      expect(parseDateInputValue(value)).toBeNull();
    },
  );
});

describe('dateInputValueToIso', () => {
  it('produces the canonical local-midnight ISO used for storage', () => {
    expect(dateInputValueToIso('2025-01-31')).toBe(isoDate('2025-01-31'));
  });

  it('returns null for invalid input', () => {
    expect(dateInputValueToIso('nope')).toBeNull();
    expect(dateInputValueToIso('2025-02-29')).toBeNull(); // not a leap year
  });

  it('accepts a leap day', () => {
    expect(dateInputValueToIso('2024-02-29')).toBe(isoDate('2024-02-29'));
  });
});

describe('edit-form round trip (regression: dates must not shift a day)', () => {
  // Includes both DST transitions in Sydney (first Sunday of April / October),
  // the start and end of a year, and a leap day.
  it.each(['2025-01-01', '2025-01-31', '2025-04-06', '2025-10-05', '2024-02-29', '2025-12-31', '2026-06-15'])(
    'stored %s → input value → stored is lossless',
    ymd => {
      const stored = isoDate(ymd);
      const shown = toDateInputValue(stored);
      expect(shown).toBe(ymd);
      expect(dateInputValueToIso(shown)).toBe(stored);
    },
  );

  it('repeated round trips are stable (no drift)', () => {
    let stored = isoDate('2025-03-01');
    for (let i = 0; i < 5; i++) stored = dateInputValueToIso(toDateInputValue(stored))!;
    expect(stored).toBe(isoDate('2025-03-01'));
  });
});

describe('todayInputValue', () => {
  it('uses the injected now, in local time', () => {
    // 2025-01-31T13:30Z is already 1 Feb 00:30 in Sydney.
    expect(todayInputValue(new Date('2025-01-31T13:30:00.000Z'))).toBe('2025-02-01');
    expect(todayInputValue(new Date(2026, 1, 10, 12))).toBe('2026-02-10');
  });
});

describe('formatDisplayDate', () => {
  it('formats day-first in local time', () => {
    expect(formatDisplayDate(isoDate('2025-01-31'))).toBe('31/01/2025');
  });

  it.each(['', 'garbage', '2025-13-45'])('renders an em dash for invalid input %j', value => {
    expect(formatDisplayDate(value)).toBe('—');
  });
});

describe('compareIsoDesc', () => {
  it('sorts newest first', () => {
    const dates = [isoDate('2025-01-02'), isoDate('2025-03-01'), isoDate('2024-12-31'), isoDate('2025-03-01')];
    expect([...dates].sort(compareIsoDesc)).toEqual([
      isoDate('2025-03-01'),
      isoDate('2025-03-01'),
      isoDate('2025-01-02'),
      isoDate('2024-12-31'),
    ]);
  });

  it('returns 0 for equal values and a sign otherwise', () => {
    expect(compareIsoDesc('a', 'a')).toBe(0);
    expect(compareIsoDesc('2025-01-01T00:00:00.000Z', '2025-01-02T00:00:00.000Z')).toBeGreaterThan(0);
    expect(compareIsoDesc('2025-01-02T00:00:00.000Z', '2025-01-01T00:00:00.000Z')).toBeLessThan(0);
  });
});

describe('toCanonicalIso', () => {
  it('leaves canonical ISO unchanged', () => {
    expect(toCanonicalIso('2025-01-30T13:00:00.000Z')).toBe('2025-01-30T13:00:00.000Z');
  });

  it('normalises other parseable strings to toISOString() form', () => {
    expect(toCanonicalIso('2025-01-30T13:00:00Z')).toBe('2025-01-30T13:00:00.000Z');
    expect(toCanonicalIso('2025-01-31T00:00:00+11:00')).toBe('2025-01-30T13:00:00.000Z');
  });

  it.each([
    ['empty', ''],
    ['whitespace', '   '],
    ['garbage', 'yesterday-ish'],
    ['number', 1738242000000],
    ['null', null],
    ['undefined', undefined],
    ['object', {}],
  ])('returns null for %s', (_label, value) => {
    expect(toCanonicalIso(value)).toBeNull();
  });
});
