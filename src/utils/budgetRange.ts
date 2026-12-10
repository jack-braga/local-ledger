import { format } from 'date-fns';
import { MONTH_ABBR, MONTH_NAMES, MonthRef } from './budgetCalculations';

/**
 * Budget-page review range. The Budget page has no date control of its own: it
 * reviews the shared date filter (the same one Dashboard and Transactions use),
 * widened to whole months because budgets are monthly. Pure: `now` is always
 * passed in. Unit-tested in `budgetRange.test.ts`.
 */

export function monthsBack(now: Date, n: number): MonthRef {
  let year = now.getFullYear();
  let month = now.getMonth() - n;
  while (month < 0) {
    month += 12;
    year -= 1;
  }
  return { year, month };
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

/**
 * The whole months the Budget page reviews for the shared date filter:
 * - start and end → the months they touch
 * - start only → start month to the current month
 * - end only → first month with data to the end month
 * - neither ("All time") → first month with data to the current month
 * `earliestData` is the earliest transaction date (null when there's no data).
 */
export function budgetMonthsForFilter(
  dateRange: { startDate: Date | null; endDate: Date | null },
  earliestData: Date | null,
  now: Date,
): { start: MonthRef; end: MonthRef } {
  const toRef = (d: Date): MonthRef => ({ year: d.getFullYear(), month: d.getMonth() });
  const current = toRef(now);
  const first = earliestData ? toRef(earliestData) : current;
  const { startDate, endDate } = dateRange;
  const start = startDate ? toRef(startDate) : first;
  const end = endDate ? toRef(endDate) : current;
  // "All time" with data only in the future (clock skew) shouldn't produce an empty range.
  const startsAfterEnd = start.year > end.year || (start.year === end.year && start.month > end.month);
  return startsAfterEnd && !startDate && !endDate ? { start: end, end } : { start, end };
}
