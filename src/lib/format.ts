/**
 * Currency formatting for the app's base locale (en-AU).
 *
 * Fixes an inconsistency where some call sites used
 * `toLocaleString('en-AU', { minimumFractionDigits: 2 })` (which allows a
 * stray 3rd decimal, e.g. "$2,295.891") and others used `toFixed(2)` (no
 * thousands separators). This pins both min and max fraction digits.
 */
export function formatCurrency(value: number, opts: { decimals?: number } = {}): string {
  const decimals = opts.decimals ?? 2;
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}$${Math.abs(safe).toLocaleString('en-AU', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

/** Whole-dollar currency, e.g. "$1,235". */
export function formatCurrency0(value: number): string {
  return formatCurrency(value, { decimals: 0 });
}
