import { format, isValid, parse, parseISO } from 'date-fns';

/**
 * Date conventions (read before touching dates):
 *
 * - `Transaction.date` is stored as a full ISO-8601 UTC instant produced by
 *   `Date#toISOString()` for **local midnight** of the civil day, e.g. an AU
 *   (UTC+10) transaction on 31 Jan 2025 is stored as "2025-01-30T14:00:00.000Z".
 * - Never derive the civil day with `iso.split('T')[0]` or `slice(0, 10)`: that
 *   yields the *UTC* day, which is the previous day for anyone east of UTC.
 *   Use the helpers below, which go through the local timezone.
 * - Because storage is canonical `toISOString()` output, ISO strings sort
 *   chronologically with plain string comparison (see `compareIsoDesc`).
 */

/** `yyyy-MM-dd` (the value format of `<input type="date">`) for a stored ISO date or Date, in local time. */
export function toDateInputValue(value: string | Date | null | undefined): string {
  if (!value) return '';
  const d = typeof value === 'string' ? parseISO(value) : value;
  return isValid(d) ? format(d, 'yyyy-MM-dd') : '';
}

/** Parse a `yyyy-MM-dd` input value as local midnight. Returns null when invalid. */
export function parseDateInputValue(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = parse(value, 'yyyy-MM-dd', new Date());
  return isValid(d) ? d : null;
}

/** Convert a `yyyy-MM-dd` input value to the stored ISO representation. Returns null when invalid. */
export function dateInputValueToIso(value: string): string | null {
  const d = parseDateInputValue(value);
  return d ? d.toISOString() : null;
}

/** Today's local date as a `yyyy-MM-dd` input value. `now` is injectable for tests. */
export function todayInputValue(now: Date = new Date()): string {
  return format(now, 'yyyy-MM-dd');
}

/** Display format used across the app (Australian day-first). */
export function formatDisplayDate(iso: string): string {
  const d = parseISO(iso);
  return isValid(d) ? format(d, 'dd/MM/yyyy') : '—';
}

/** Comparator for newest-first ordering of canonical ISO strings (no Date allocation). */
export function compareIsoDesc(a: string, b: string): number {
  return a < b ? 1 : a > b ? -1 : 0;
}

/** Normalise any parseable date string to canonical `toISOString()` form, or null. */
export function toCanonicalIso(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const d = new Date(value);
  return isValid(d) ? d.toISOString() : null;
}
