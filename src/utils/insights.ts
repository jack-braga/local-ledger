import { addDays, differenceInCalendarDays, parseISO, startOfDay } from 'date-fns';
import { RecurringExpense, Transaction } from '@/types/finance';
import { MonthRef, toMonthKey, transactionMonthKey } from './budgetCalculations';
import { monthsBack } from './budgetRange';
import { merchantKey } from './similarTransactions';

/**
 * Dashboard insights. Design principle (from the behavioural research on
 * spending feedback): numbers are more useful *relative to your own norm* and
 * *forward-looking* than as raw totals — "you've spent 20% more than usual by
 * this point in the month" and "$240 of bills due this week" prompt action;
 * "$3,412 spent" doesn't. All functions are pure; `now` is always passed in.
 *
 * "Spending" here means expense transactions (negative amounts), summed as
 * positive numbers. Transfers between your own accounts count as spending unless
 * they're excluded by the account filter — see ROADMAP ("exclude from budgets").
 */

function spendOf(t: Transaction): number {
  return t.amount < 0 ? -t.amount : 0;
}

function dayOfMonth(iso: string): number {
  return parseISO(iso).getDate();
}

/** The month `n` months before `now`'s month. */
function monthBefore(now: Date, n: number): MonthRef {
  return monthsBack(now, n);
}

function daysInMonth(ref: MonthRef): number {
  return new Date(ref.year, ref.month + 1, 0).getDate();
}

/** Previous complete months (most recent first) that fall on or after the first month with data. */
function comparisonMonths(transactions: Transaction[], now: Date, lookbackMonths: number): MonthRef[] {
  let earliest: string | null = null;
  for (const t of transactions) {
    const key = transactionMonthKey(t.date);
    if (key && (!earliest || key < earliest)) earliest = key;
  }
  if (!earliest) return [];
  const out: MonthRef[] = [];
  for (let i = 1; i <= lookbackMonths; i++) {
    const m = monthBefore(now, i);
    if (toMonthKey(m.year, m.month) >= earliest) out.push(m);
  }
  return out;
}

export interface MonthToDateComparison {
  /** Spending this month up to and including today. */
  spentToDate: number;
  /** Average spending in previous months up to the same day of the month. */
  typicalToDate: number;
  /** Average full-month spending over the same previous months. */
  typicalFullMonth: number;
  /** (spentToDate − typicalToDate) / typicalToDate × 100, or null with no history. */
  changePercent: number | null;
  /** Number of previous months the "typical" figures are based on. */
  monthsCompared: number;
}

/** This month so far vs your typical month *at the same point* — a like-for-like pace check. */
export function monthToDateComparison(
  transactions: Transaction[],
  now: Date,
  lookbackMonths = 3,
): MonthToDateComparison {
  const today = now.getDate();
  const currentKey = toMonthKey(now.getFullYear(), now.getMonth());
  const months = comparisonMonths(transactions, now, lookbackMonths);
  const byKey = new Map(months.map(m => [toMonthKey(m.year, m.month), { toDate: 0, full: 0, cutoff: Math.min(today, daysInMonth(m)) }]));

  let spentToDate = 0;
  for (const t of transactions) {
    const spend = spendOf(t);
    if (!spend) continue;
    const key = transactionMonthKey(t.date);
    if (!key) continue;
    if (key === currentKey) {
      if (dayOfMonth(t.date) <= today) spentToDate += spend;
      continue;
    }
    const bucket = byKey.get(key);
    if (!bucket) continue;
    bucket.full += spend;
    if (dayOfMonth(t.date) <= bucket.cutoff) bucket.toDate += spend;
  }

  const n = months.length;
  const buckets = [...byKey.values()];
  const typicalToDate = n ? buckets.reduce((s, b) => s + b.toDate, 0) / n : 0;
  const typicalFullMonth = n ? buckets.reduce((s, b) => s + b.full, 0) / n : 0;
  return {
    spentToDate,
    typicalToDate,
    typicalFullMonth,
    changePercent: typicalToDate > 0 ? ((spentToDate - typicalToDate) / typicalToDate) * 100 : null,
    monthsCompared: n,
  };
}

export interface UpcomingBill {
  description: string;
  amount: number; // positive
  dueDate: Date;
  daysUntil: number;
  categoryId: string | null;
}

/**
 * Next expected occurrence of each recurring expense within `horizonDays`.
 * Series that have stopped (no charge for more than two cycles) are skipped,
 * as are ones already charged within the current cycle.
 */
export function upcomingBills(recurring: RecurringExpense[], now: Date, horizonDays = 14): UpcomingBill[] {
  const today = startOfDay(now);
  const out: UpcomingBill[] = [];
  for (const r of recurring) {
    if (r.frequency <= 0) continue;
    const last = startOfDay(parseISO(r.lastDate));
    const sinceLast = differenceInCalendarDays(today, last);
    if (sinceLast > r.frequency * 2 + 3) continue; // looks cancelled
    let due = addDays(last, r.frequency);
    while (differenceInCalendarDays(due, today) < 0) due = addDays(due, r.frequency);
    const daysUntil = differenceInCalendarDays(due, today);
    if (daysUntil > horizonDays) continue;
    out.push({ description: r.description, amount: Math.abs(r.averageAmount), dueDate: due, daysUntil, categoryId: r.categoryId });
  }
  return out.sort((a, b) => a.daysUntil - b.daysUntil || b.amount - a.amount);
}

export interface CategoryMover {
  categoryId: string;
  spentToDate: number;
  typicalToDate: number;
  /** spentToDate − typicalToDate (positive = spending more than usual). */
  delta: number;
}

/**
 * Categories whose spending so far this month differs most from your typical
 * month at the same point. Uses net spend per category (refunds offset), like budgets.
 */
export function categoryMovers(
  transactions: Transaction[],
  now: Date,
  { lookbackMonths = 3, limit = 3, minDelta = 20 }: { lookbackMonths?: number; limit?: number; minDelta?: number } = {},
): CategoryMover[] {
  const today = now.getDate();
  const currentKey = toMonthKey(now.getFullYear(), now.getMonth());
  const months = comparisonMonths(transactions, now, lookbackMonths);
  if (months.length === 0) return [];
  const cutoffs = new Map(months.map(m => [toMonthKey(m.year, m.month), Math.min(today, daysInMonth(m))]));

  // Signed sums so refunds offset purchases within a category.
  const current = new Map<string | null, number>();
  const previous = new Map<string | null, number>();
  for (const t of transactions) {
    const key = transactionMonthKey(t.date);
    if (!key) continue;
    const day = dayOfMonth(t.date);
    if (key === currentKey) {
      if (day <= today) current.set(t.categoryId, (current.get(t.categoryId) ?? 0) + t.amount);
    } else if (cutoffs.has(key) && day <= cutoffs.get(key)!) {
      previous.set(t.categoryId, (previous.get(t.categoryId) ?? 0) + t.amount);
    }
  }

  const ids = new Set([...current.keys(), ...previous.keys()]);
  const movers: CategoryMover[] = [];
  for (const id of ids) {
    // Uncategorised swings mostly reflect categorising progress, not behaviour.
    if (id === null) continue;
    const spentToDate = Math.max(0, -(current.get(id) ?? 0));
    const typicalToDate = Math.max(0, -(previous.get(id) ?? 0) / months.length);
    const delta = spentToDate - typicalToDate;
    if (Math.abs(delta) >= minDelta) movers.push({ categoryId: id, spentToDate, typicalToDate, delta });
  }
  return movers.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, limit);
}

/** The biggest expenses, largest first. */
export function largestExpenses(transactions: Transaction[], limit = 5): Transaction[] {
  return transactions
    .filter(t => t.amount < 0)
    .sort((a, b) => a.amount - b.amount)
    .slice(0, limit);
}

export interface MerchantTotal {
  key: string;
  /** A representative (most recent) original description. */
  label: string;
  total: number;
  count: number;
}

/** Where the money goes, by merchant (descriptions normalised with `merchantKey`). */
export function topMerchants(transactions: Transaction[], limit = 5): MerchantTotal[] {
  const groups = new Map<string, MerchantTotal & { latest: string }>();
  for (const t of transactions) {
    if (t.amount >= 0) continue;
    const key = merchantKey(t.description);
    const g = groups.get(key) ?? { key, label: t.description, total: 0, count: 0, latest: '' };
    g.total += -t.amount;
    g.count++;
    if (t.date > g.latest) {
      g.latest = t.date;
      g.label = t.description;
    }
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => b.total - a.total)
    .slice(0, limit)
    .map(({ key, label, total, count }) => ({ key, label, total, count }));
}
