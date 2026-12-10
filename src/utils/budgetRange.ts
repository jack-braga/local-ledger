import { format } from 'date-fns';
import { MONTH_ABBR, MONTH_NAMES, MonthRef } from './budgetCalculations';

/**
 * Budget-page review-range helpers (whole months). Pure: `now` is always passed
 * in. Unit-tested in `budgetRange.test.ts`.
 */

export type RangePreset = 'thisMonth' | '3m' | '6m' | '12m' | 'thisYear' | 'custom';

export const PRESET_LABELS: Record<RangePreset, string> = {
  thisMonth: 'This month',
  '3m': 'Last 3 months',
  '6m': 'Last 6 months',
  '12m': 'Last 12 months',
  thisYear: 'This year',
  custom: 'Custom',
};

export function monthInputValue(ref: MonthRef): string {
  return `${ref.year}-${String(ref.month + 1).padStart(2, '0')}`;
}

export function parseMonthInput(value: string): MonthRef | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]) - 1 };
}

export function monthsBack(now: Date, n: number): MonthRef {
  let year = now.getFullYear();
  let month = now.getMonth() - n;
  while (month < 0) {
    month += 12;
    year -= 1;
  }
  return { year, month };
}

export function presetRange(
  preset: RangePreset,
  now: Date,
  customStart: string,
  customEnd: string,
): { start: MonthRef; end: MonthRef } {
  const thisMonth: MonthRef = { year: now.getFullYear(), month: now.getMonth() };
  switch (preset) {
    case 'thisMonth':
      return { start: thisMonth, end: thisMonth };
    case '3m':
      return { start: monthsBack(now, 2), end: thisMonth };
    case '6m':
      return { start: monthsBack(now, 5), end: thisMonth };
    case '12m':
      return { start: monthsBack(now, 11), end: thisMonth };
    case 'thisYear':
      return { start: { year: now.getFullYear(), month: 0 }, end: thisMonth };
    case 'custom':
      return {
        start: parseMonthInput(customStart) ?? thisMonth,
        end: parseMonthInput(customEnd) ?? thisMonth,
      };
  }
}

export function rangeLabel(months: MonthRef[]): string {
  if (months.length === 0) return 'No months selected';
  const first = months[0];
  const last = months[months.length - 1];
  if (months.length === 1) return `${MONTH_NAMES[first.month]} ${first.year}`;
  return `${MONTH_ABBR[first.month]} ${first.year} – ${MONTH_ABBR[last.month]} ${last.year}`;
}

export function subMonths(ref: MonthRef, n: number): MonthRef {
  let year = ref.year;
  let month = ref.month - n;
  while (month < 0) {
    month += 12;
    year -= 1;
  }
  return { year, month };
}

/** Seed the Budget range from the shared date filter (whole-month snapped), handling one-sided filters. */
export function deriveSeedFromFilter(
  dateRange: { startDate: Date | null; endDate: Date | null },
  now: Date,
): { preset: RangePreset; customStart: string; customEnd: string } {
  const { startDate, endDate } = dateRange;
  const currentMonth: MonthRef = { year: now.getFullYear(), month: now.getMonth() };
  const toRef = (d: Date): MonthRef => ({ year: d.getFullYear(), month: d.getMonth() });

  if (startDate || endDate) {
    let startRef: MonthRef;
    let endRef: MonthRef;
    if (startDate && endDate) {
      startRef = toRef(startDate);
      endRef = toRef(endDate);
    } else if (startDate) {
      startRef = toRef(startDate);
      endRef = currentMonth;
    } else {
      endRef = toRef(endDate!);
      startRef = subMonths(endRef, 5);
    }
    return { preset: 'custom', customStart: monthInputValue(startRef), customEnd: monthInputValue(endRef) };
  }
  // Default to the current month: "how am I doing right now?" is the question
  // most visits ask, and averages over past months hide this month's overspend.
  return {
    preset: 'thisMonth',
    customStart: monthInputValue(currentMonth),
    customEnd: monthInputValue(currentMonth),
  };
}

/** True when the shared date filter isn't aligned to whole months (so Budget widened/snapped it). */
export function isDateFilterSnapped(dateRange: { startDate: Date | null; endDate: Date | null }): boolean {
  const { startDate, endDate } = dateRange;
  if (!startDate && !endDate) return false;
  if ((!!startDate) !== (!!endDate)) return true; // one-sided → widened to whole months
  const startSnapped = startDate ? startDate.getDate() !== 1 : false;
  const endSnapped = endDate
    ? endDate.getDate() !== new Date(endDate.getFullYear(), endDate.getMonth() + 1, 0).getDate()
    : false;
  return startSnapped || endSnapped;
}

export function formatFilterRange(dateRange: { startDate: Date | null; endDate: Date | null }): string {
  const { startDate, endDate } = dateRange;
  const fmt = (d: Date) => format(d, 'd MMM yyyy');
  if (startDate && endDate) return `${fmt(startDate)} – ${fmt(endDate)}`;
  if (startDate) return `from ${fmt(startDate)}`;
  if (endDate) return `up to ${fmt(endDate)}`;
  return '';
}
