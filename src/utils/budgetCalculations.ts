import { parseISO, isValid, format } from 'date-fns';
import { Transaction, CategoryBudget, BudgetStatusLevel, RecurringExpense } from '@/types/finance';

/**
 * Budget calculation engine.
 *
 * Design notes:
 * - "Spent" is NET: income/refunds in a category offset expenses. A category's
 *   monthly spend is `max(0, -(sum of signed amounts))` — clamped so a net inflow
 *   never renders as negative spend. See CAVEAT below.
 * - The engine works on a whole-month basis (budgets are monthly). A review range
 *   is a set of whole months; the UI is responsible for snapping any date range to
 *   month boundaries before calling in here.
 * - All date bucketing is done on civil (local) days via date-fns to avoid the
 *   UTC-midnight timezone shift that `new Date('YYYY-MM-DD')` causes. Note that
 *   transactions are stored as UTC instants (see csvParser), so bucketing follows
 *   the runtime timezone; a boundary-day transaction viewed in a very different
 *   timezone could land in an adjacent month. Acceptable for a single-user local
 *   app — see ROADMAP.md for the date-normalisation follow-up.
 * - `now`/current-month is always passed in (never read from the system clock here)
 *   so every function is pure and deterministic for tests.
 *
 * CAVEAT (net spending): if a transfer or credit-card payment lands in a *spending*
 * category, its credit will offset real spend and understate the category. The app
 * has no transfer type, so keep transfers/card payments uncategorised or in a
 * dedicated non-budgeted category. Tracked as a future hardening item in ROADMAP.
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * How far ahead of an even pace the in-progress month may run before it is
 * flagged "ahead of pace" (1.1 = 10% more than the elapsed share of the budget).
 */
export const PACE_TOLERANCE = 1.1;

/** Mean days per month (Gregorian): 365.2425 / 12. Used to annualise cadences. */
export const AVG_DAYS_PER_MONTH = 365.2425 / 12;

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export const MONTH_ABBR = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

// ---------------------------------------------------------------------------
// Month helpers
// ---------------------------------------------------------------------------

/** A whole month. `month` is 0-based (0 = January) to match `Date.getMonth()`. */
export interface MonthRef {
  year: number;
  month: number;
}

/** `2026-01` style key for a year/0-based-month pair. */
export function toMonthKey(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

/**
 * Civil-month key (`2026-01`) for a transaction date string, timezone-safe.
 * Returns null for unparseable dates.
 */
export function transactionMonthKey(dateISO: string): string | null {
  const d = parseISO(dateISO);
  if (!isValid(d)) return null;
  return format(d, 'yyyy-MM');
}

/**
 * Inclusive list of whole months from `start` to `end`. Returns [] if start is
 * after end. Capped to guard against pathological inputs.
 */
export function enumerateMonths(start: MonthRef, end: MonthRef): MonthRef[] {
  const out: MonthRef[] = [];
  let y = start.year;
  let m = start.month;
  const MAX = 1200; // 100 years — a safety valve, never hit in practice
  while ((y < end.year || (y === end.year && m <= end.month)) && out.length < MAX) {
    out.push({ year: y, month: m });
    m++;
    if (m > 11) {
      m = 0;
      y++;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Spend index (single pass over all transactions)
// ---------------------------------------------------------------------------

/**
 * Precomputed net spend, keyed by category then civil-month. The stored value is
 * the *signed* sum of amounts (income positive, expense negative); callers clamp.
 */
export interface SpendIndex {
  byCategoryMonth: Map<string, Map<string, number>>;
}

/**
 * Build the spend index in one pass. Optionally restrict to a set of accounts
 * (empty/undefined = all accounts). Uncategorised transactions are skipped.
 */
export function buildSpendIndex(
  transactions: Transaction[],
  accountIds?: string[],
): SpendIndex {
  const accountSet = accountIds && accountIds.length > 0 ? new Set(accountIds) : null;
  const byCategoryMonth = new Map<string, Map<string, number>>();

  for (const t of transactions) {
    if (t.categoryId == null) continue;
    if (accountSet && !accountSet.has(t.accountId)) continue;
    const key = transactionMonthKey(t.date);
    if (!key) continue;

    let months = byCategoryMonth.get(t.categoryId);
    if (!months) {
      months = new Map<string, number>();
      byCategoryMonth.set(t.categoryId, months);
    }
    months.set(key, (months.get(key) ?? 0) + t.amount);
  }

  return { byCategoryMonth };
}

/** Net spend (clamped ≥ 0) for one category in one month. */
export function netSpentInMonth(index: SpendIndex, categoryId: string, monthKey: string): number {
  const signed = index.byCategoryMonth.get(categoryId)?.get(monthKey) ?? 0;
  return Math.max(0, -signed);
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

/** Percent of budget used; `budget <= 0` maps spend to 0% (no budget) or 100%. */
export function percentUsed(spent: number, budget: number): number {
  if (budget > 0) return (spent / budget) * 100;
  return spent > 0 ? 100 : 0;
}

/**
 * Status for a finished period — a past month, or an average of past months.
 * Being anywhere within budget is a success; only going over is flagged.
 * (Fixed costs routinely sit at 95–100% of their budget; that's not a warning.)
 */
export function completedPeriodStatus(percent: number): BudgetStatusLevel {
  return percent > 100 ? 'over' : 'under';
}

/**
 * Status for the in-progress month, judged against an even pace: 60% spent on
 * the 28th is fine, 60% spent on the 5th is worth a look.
 * `elapsedFraction` is the share of the month gone (see `monthElapsedFraction`).
 */
export function inProgressStatus(spent: number, budget: number, elapsedFraction: number): BudgetStatusLevel {
  if (budget <= 0) return spent > 0 ? 'over' : 'under';
  if (spent > budget) return 'over';
  if (spent > budget * Math.min(1, elapsedFraction) * PACE_TOLERANCE) return 'warning';
  return 'under';
}

// ---------------------------------------------------------------------------
// Per-month and per-range status
// ---------------------------------------------------------------------------

export interface MonthSpend {
  monthKey: string;
  year: number;
  month: number;
  spent: number;
  budgeted: number;
  percentUsed: number;
  status: BudgetStatusLevel;
  /** True when this is the in-progress current month (partial data). */
  isPartial: boolean;
  /** True when this month is in the future (no data yet). */
  isFuture: boolean;
}

export interface RangeBudgetStatus {
  categoryId: string;
  monthlyBudget: number;
  monthCount: number;
  /** The in-progress current month, when it's inside the range. */
  currentMonth: MonthSpend | null;
  /** Months excluding the in-progress current month — the basis for the average. */
  completeMonthCount: number;
  /** Budget for the non-future months in range (future months haven't happened yet). */
  totalBudgeted: number;
  totalSpent: number;
  remaining: number;
  /** Average monthly spend across complete months (the "average month" lens). */
  averageMonthlySpent: number;
  averagePercentUsed: number;
  averageStatus: BudgetStatusLevel;
  months: MonthSpend[];
}

/**
 * Budget status for one category across a set of whole months.
 * `currentMonthKey` flags the in-progress month so it can be excluded from the
 * average (a half-finished month would otherwise drag it down);
 * `currentMonthElapsed` (0–1, see `monthElapsedFraction`) judges that month's pace.
 */
export function calculateRangeBudgetStatus(
  categoryId: string,
  monthlyBudget: number,
  months: MonthRef[],
  index: SpendIndex,
  currentMonthKey: string,
  currentMonthElapsed = 1,
): RangeBudgetStatus {
  const monthSpends: MonthSpend[] = months.map(({ year, month }) => {
    const monthKey = toMonthKey(year, month);
    const spent = netSpentInMonth(index, categoryId, monthKey);
    const pct = percentUsed(spent, monthlyBudget);
    const isPartial = monthKey === currentMonthKey;
    const isFuture = monthKey > currentMonthKey;
    return {
      monthKey,
      year,
      month,
      spent,
      budgeted: monthlyBudget,
      percentUsed: pct,
      status: isPartial
        ? inProgressStatus(spent, monthlyBudget, currentMonthElapsed)
        : isFuture
          ? 'under'
          : completedPeriodStatus(pct),
      isPartial,
      isFuture,
    };
  });

  const monthCount = monthSpends.length;
  // "Complete" months are strictly in the past: the in-progress current month is
  // partial, and future months have no data — both would distort the average.
  const pastMonths = monthSpends.filter(m => !m.isPartial && !m.isFuture);
  const completeMonthCount = pastMonths.length;

  const totalSpent = monthSpends.reduce((sum, m) => sum + m.spent, 0);
  const totalBudgeted = monthlyBudget * monthSpends.filter(m => !m.isFuture).length;

  // Average over complete past months. If none (e.g. only the current month is
  // selected), fall back to the non-future months so we still show something.
  const avgBasis = pastMonths.length > 0 ? pastMonths : monthSpends.filter(m => !m.isFuture);
  const avgDenominator = avgBasis.length || 1;
  const averageMonthlySpent = avgBasis.reduce((sum, m) => sum + m.spent, 0) / avgDenominator;
  const avgPct = percentUsed(averageMonthlySpent, monthlyBudget);
  const currentMonth = monthSpends.find(m => m.isPartial) ?? null;
  // With no complete month to average, the "average" is the in-progress month: judge it by pace.
  const averageStatus =
    pastMonths.length === 0 && currentMonth ? currentMonth.status : completedPeriodStatus(avgPct);

  return {
    categoryId,
    monthlyBudget,
    monthCount,
    currentMonth,
    completeMonthCount,
    totalBudgeted,
    totalSpent,
    remaining: totalBudgeted - totalSpent,
    averageMonthlySpent,
    averagePercentUsed: avgPct,
    averageStatus,
    months: monthSpends,
  };
}

export function calculateAllRangeBudgetStatuses(
  budgets: CategoryBudget[],
  months: MonthRef[],
  index: SpendIndex,
  currentMonthKey: string,
  currentMonthElapsed = 1,
): RangeBudgetStatus[] {
  return budgets.map(b =>
    calculateRangeBudgetStatus(b.categoryId, b.monthlyAmount, months, index, currentMonthKey, currentMonthElapsed),
  );
}

export interface OverallAdherence {
  totalBudgeted: number;
  totalSpent: number;
  totalRemaining: number;
  /** Remaining as a percent of budgeted (can be negative when over budget). */
  adherencePercent: number;
  /** Categories whose average month is over budget. */
  overCount: number;
}

export function calculateOverallAdherence(statuses: RangeBudgetStatus[]): OverallAdherence {
  const totalBudgeted = statuses.reduce((s, x) => s + x.totalBudgeted, 0);
  const totalSpent = statuses.reduce((s, x) => s + x.totalSpent, 0);
  const totalRemaining = totalBudgeted - totalSpent;
  const adherencePercent = totalBudgeted > 0 ? (totalRemaining / totalBudgeted) * 100 : 0;
  const overCount = statuses.filter(s => s.averageStatus === 'over').length;
  return { totalBudgeted, totalSpent, totalRemaining, adherencePercent, overCount };
}

// ---------------------------------------------------------------------------
// Current-month pace & suggestions
// ---------------------------------------------------------------------------

/** Fraction of `now`'s calendar month that has elapsed, counting today as elapsed (0 < f ≤ 1). */
export function monthElapsedFraction(now: Date): number {
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return now.getDate() / daysInMonth;
}

/** Days left in `now`'s month including today (≥ 1). */
export function daysLeftInMonth(now: Date): number {
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return daysInMonth - now.getDate() + 1;
}

export interface MonthPace {
  /** Straight-line projection of month-end spend at the current rate. */
  projected: number;
  /** Budget that "should" be used by now if spending evenly. */
  expectedByNow: number;
  /** Spend per remaining day (incl. today) that keeps you within budget; 0 when already over. */
  dailyAllowance: number;
  /** Spending faster than an even pace would allow. */
  aheadOfPace: boolean;
}

/**
 * Pace for the in-progress month. A straight-line projection is crude for lumpy
 * spending (rent on the 1st), so the UI presents it as a guide, not a verdict.
 */
export function monthPace(spent: number, budget: number, now: Date): MonthPace {
  const fraction = monthElapsedFraction(now);
  const expectedByNow = budget * fraction;
  return {
    projected: spent / fraction,
    expectedByNow,
    dailyAllowance: Math.max(0, budget - spent) / daysLeftInMonth(now),
    aheadOfPace: spent > expectedByNow,
  };
}

/**
 * A starting budget for a category: its average monthly net spend over the given
 * (complete) months, rounded up to a tidy step. Returns 0 when there's no spend.
 */
export function suggestMonthlyBudget(index: SpendIndex, categoryId: string, months: MonthRef[], step = 10): number {
  if (months.length === 0) return 0;
  const total = months.reduce((sum, m) => sum + netSpentInMonth(index, categoryId, toMonthKey(m.year, m.month)), 0);
  const avg = total / months.length;
  return avg > 0 ? Math.ceil(avg / step) * step : 0;
}

// ---------------------------------------------------------------------------
// Recurring expense detection
// ---------------------------------------------------------------------------

function normalizeDescription(desc: string): string {
  return desc
    .toLowerCase()
    .trim()
    .replace(/\s+\d{2}[/-]\d{2}[/-]?\d{0,4}\s*$/g, '') // trailing dates
    .replace(/\s+#\d+\s*$/g, '') // trailing reference numbers
    .replace(/\s{2,}/g, ' ');
}

/** Monthly-equivalent cost of a recurring expense, normalised by its frequency. */
export function monthlyEquivalent(expense: RecurringExpense): number {
  if (expense.frequency <= 0) return 0;
  return Math.abs(expense.averageAmount) * (AVG_DAYS_PER_MONTH / expense.frequency);
}

/** Total estimated monthly cost across all detected recurring expenses. */
export function totalMonthlyRecurring(expenses: RecurringExpense[]): number {
  return expenses.reduce((sum, e) => sum + monthlyEquivalent(e), 0);
}

/**
 * Detect recurring expenses by grouping similar descriptions and keeping groups
 * that repeat on a stable amount (low coefficient of variation) at a weekly,
 * fortnightly, or monthly cadence.
 */
export function detectRecurringExpenses(
  transactions: Transaction[],
  minOccurrences = 3,
): RecurringExpense[] {
  const MAX_CV = 0.15; // max coefficient of variation for "stable" amounts
  const expenses = transactions.filter(t => t.amount < 0);
  const groups = new Map<string, Transaction[]>();

  for (const t of expenses) {
    const key = normalizeDescription(t.description);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }

  const recurring: RecurringExpense[] = [];

  for (const txns of groups.values()) {
    if (txns.length < minOccurrences) continue;

    const sorted = [...txns].sort(
      (a, b) => parseISO(a.date).getTime() - parseISO(b.date).getTime(),
    );
    const amounts = sorted.map(t => Math.abs(t.amount));
    const mean = amounts.reduce((s, a) => s + a, 0) / amounts.length;
    if (mean === 0) continue;

    const variance = amounts.reduce((s, a) => s + (a - mean) ** 2, 0) / amounts.length;
    const cv = Math.sqrt(variance) / mean;
    if (cv > MAX_CV) continue;

    const intervals: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const days =
        (parseISO(sorted[i].date).getTime() - parseISO(sorted[i - 1].date).getTime()) /
        (1000 * 60 * 60 * 24);
      intervals.push(days);
    }
    const avgInterval = intervals.reduce((s, d) => s + d, 0) / intervals.length;

    const isMonthly = avgInterval >= 25 && avgInterval <= 35;
    const isBiWeekly = avgInterval >= 12 && avgInterval <= 16;
    const isWeekly = avgInterval >= 5 && avgInterval <= 9;
    if (!isMonthly && !isBiWeekly && !isWeekly) continue;

    recurring.push({
      description: sorted[0].description,
      averageAmount: -mean,
      frequency: Math.round(avgInterval),
      occurrenceCount: sorted.length,
      categoryId: sorted[sorted.length - 1].categoryId,
      lastDate: sorted[sorted.length - 1].date,
    });
  }

  return recurring.sort((a, b) => a.averageAmount - b.averageAmount);
}
