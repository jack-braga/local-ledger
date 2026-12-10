/**
 * Currency formatting.
 *
 * Every money value in the UI goes through `formatCurrency` so decimals,
 * separators and the currency symbol stay consistent. The display currency is
 * the user's Settings → Currency choice; `FinanceProvider` calls
 * `setDisplayCurrency` whenever it changes, so call sites don't need to thread
 * the currency through props.
 */

const LOCALE = 'en-AU';
let displayCurrency = 'AUD';
const formatterCache = new Map<string, Intl.NumberFormat>();

export function setDisplayCurrency(code: string): void {
  displayCurrency = isSupportedCurrency(code) ? code : 'AUD';
}

export function getDisplayCurrency(): string {
  return displayCurrency;
}

function isSupportedCurrency(code: string): boolean {
  try {
    new Intl.NumberFormat(LOCALE, { style: 'currency', currency: code });
    return true;
  } catch {
    return false;
  }
}

function getFormatter(currency: string, decimals: number): Intl.NumberFormat {
  const key = `${currency}:${decimals}`;
  let f = formatterCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(LOCALE, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    formatterCache.set(key, f);
  }
  return f;
}

export interface FormatCurrencyOptions {
  decimals?: number;
  /** Prefix positive values with "+" (for signed transaction amounts). */
  signed?: boolean;
  /** Override the display currency (mainly for tests). */
  currency?: string;
}

/**
 * Format a money value, e.g. `-$1,234.50`. Non-finite input renders as zero so a
 * bad value can never crash a page. Pins min and max fraction digits so values
 * never show a stray third decimal.
 */
export function formatCurrency(value: number, opts: FormatCurrencyOptions = {}): string {
  const decimals = opts.decimals ?? 2;
  const safe = Number.isFinite(value) ? value : 0;
  const formatted = getFormatter(opts.currency ?? displayCurrency, decimals).format(Math.abs(safe));
  // Avoid "-$0.00" for values that round to zero.
  const roundsToZero = Math.abs(safe) < 0.5 * 10 ** -decimals;
  if (roundsToZero) return formatted;
  if (safe < 0) return `-${formatted}`;
  return opts.signed ? `+${formatted}` : formatted;
}

/** Whole-unit currency, e.g. "$1,235". */
export function formatCurrency0(value: number): string {
  return formatCurrency(value, { decimals: 0 });
}
