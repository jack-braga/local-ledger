import { addMonths, endOfDay, endOfMonth, endOfYear, format, isSameDay, startOfDay, startOfMonth, startOfYear, subDays, subMonths } from 'date-fns';

/**
 * Date-range presets shared by every page's date filter (Dashboard,
 * Transactions, Budget), so "Last 6 months" means the same thing everywhere.
 *
 * Month presets are calendar-aligned and include the current month
 * ("Last 3 months" in mid-December = 1 Oct – 31 Dec), which is what the Budget
 * page needs (it works in whole months) and what people usually mean.
 * Pure: `now` is always passed in.
 */

export type DatePresetId =
  | 'thisMonth'
  | 'lastMonth'
  | 'last3Months'
  | 'last6Months'
  | 'last12Months'
  | 'thisYear'
  | 'lastYear'
  | 'last7Days'
  | 'last30Days'
  | 'last90Days';

export interface DateRangeValue {
  start: Date;
  end: Date;
}

export const DATE_PRESETS: { id: DatePresetId; label: string }[] = [
  { id: 'thisMonth', label: 'This month' },
  { id: 'lastMonth', label: 'Last month' },
  { id: 'last3Months', label: 'Last 3 months' },
  { id: 'last6Months', label: 'Last 6 months' },
  { id: 'last12Months', label: 'Last 12 months' },
  { id: 'thisYear', label: 'This year' },
  { id: 'lastYear', label: 'Last year' },
  { id: 'last7Days', label: 'Last 7 days' },
  { id: 'last30Days', label: 'Last 30 days' },
  { id: 'last90Days', label: 'Last 90 days' },
];

/** Whole calendar months: from the start of `first` to the end of `last`. */
export function monthsRange(first: Date, last: Date): DateRangeValue {
  return { start: startOfMonth(first), end: endOfMonth(last) };
}

export function presetDateRange(id: DatePresetId, now: Date): DateRangeValue {
  switch (id) {
    case 'thisMonth':
      return monthsRange(now, now);
    case 'lastMonth':
      return monthsRange(subMonths(now, 1), subMonths(now, 1));
    case 'last3Months':
      return monthsRange(subMonths(now, 2), now);
    case 'last6Months':
      return monthsRange(subMonths(now, 5), now);
    case 'last12Months':
      return monthsRange(subMonths(now, 11), now);
    case 'thisYear':
      return { start: startOfYear(now), end: endOfYear(now) };
    case 'lastYear': {
      const lastYear = new Date(now.getFullYear() - 1, 0, 1);
      return { start: startOfYear(lastYear), end: endOfYear(lastYear) };
    }
    case 'last7Days':
      return { start: startOfDay(subDays(now, 6)), end: endOfDay(now) };
    case 'last30Days':
      return { start: startOfDay(subDays(now, 29)), end: endOfDay(now) };
    case 'last90Days':
      return { start: startOfDay(subDays(now, 89)), end: endOfDay(now) };
  }
}

/** The preset a range corresponds to (compared by calendar day), or null for a custom range. */
export function matchDatePreset(start: Date | null, end: Date | null, now: Date): DatePresetId | null {
  if (!start || !end) return null;
  for (const { id } of DATE_PRESETS) {
    const r = presetDateRange(id, now);
    if (isSameDay(r.start, start) && isSameDay(r.end, end)) return id;
  }
  return null;
}

/** True when a range covers exactly one whole calendar month. */
export function isSingleWholeMonth(start: Date | null, end: Date | null): boolean {
  if (!start || !end) return false;
  return (
    isSameDay(start, startOfMonth(start)) &&
    isSameDay(end, endOfMonth(start))
  );
}

/** The whole month `delta` months away from the month containing `date`. */
export function shiftWholeMonth(date: Date, delta: number): DateRangeValue {
  const target = addMonths(startOfMonth(date), delta);
  return monthsRange(target, target);
}

/** Human label for a date filter: a preset name, "November 2026", or "1 Nov 2026 – 10 Dec 2026". */
export function describeDateRange(start: Date | null, end: Date | null, now: Date): string {
  if (!start && !end) return 'All time';
  const preset = matchDatePreset(start, end, now);
  if (preset) return DATE_PRESETS.find(p => p.id === preset)!.label;
  if (start && end && isSingleWholeMonth(start, end)) return format(start, 'MMMM yyyy');
  const fmt = (d: Date) => format(d, 'd MMM yyyy');
  if (start && end) return `${fmt(start)} – ${fmt(end)}`;
  if (start) return `From ${fmt(start)}`;
  return `Up to ${fmt(end!)}`;
}
