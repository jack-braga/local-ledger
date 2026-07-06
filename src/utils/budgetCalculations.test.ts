import { describe, it, expect } from 'vitest';
import { Transaction, CategoryBudget } from '@/types/finance';
import {
  toMonthKey,
  transactionMonthKey,
  enumerateMonths,
  buildSpendIndex,
  netSpentInMonth,
  percentUsed,
  budgetStatusLevel,
  calculateRangeBudgetStatus,
  calculateAllRangeBudgetStatuses,
  calculateOverallAdherence,
  monthlyEquivalent,
  totalMonthlyRecurring,
  detectRecurringExpenses,
  AVG_DAYS_PER_MONTH,
} from './budgetCalculations';

// --- helpers ---------------------------------------------------------------

let idCounter = 0;
function tx(partial: Partial<Transaction> & { amount: number; date: string }): Transaction {
  return {
    id: `t${idCounter++}`,
    description: 'Test',
    currency: 'AUD',
    categoryId: 'cat-1',
    accountId: 'acc-1',
    isManualEntry: false,
    ...partial,
  };
}

const budget = (categoryId: string, monthlyAmount: number): CategoryBudget => ({
  categoryId,
  monthlyAmount,
});

// ---------------------------------------------------------------------------

describe('month helpers', () => {
  it('toMonthKey is 1-based and zero-padded', () => {
    expect(toMonthKey(2026, 0)).toBe('2026-01');
    expect(toMonthKey(2026, 11)).toBe('2026-12');
  });

  it('transactionMonthKey buckets a date-only ISO string to the correct civil month', () => {
    // The bug this guards against: new Date('2026-01-01') is UTC midnight and can
    // shift to the previous month in negative-offset timezones.
    expect(transactionMonthKey('2026-01-01')).toBe('2026-01');
    expect(transactionMonthKey('2026-03-15')).toBe('2026-03');
    expect(transactionMonthKey('2026-12-31')).toBe('2026-12');
  });

  it('transactionMonthKey returns null for garbage', () => {
    expect(transactionMonthKey('not-a-date')).toBeNull();
  });

  it('buckets a mid-month datetime string (transactions are stored as UTC instants)', () => {
    // Mid-month is unambiguous across timezones; boundary-day cross-timezone
    // behaviour is a known limitation (see ROADMAP).
    expect(transactionMonthKey('2025-06-15T03:00:00.000Z')).toBe('2025-06');
  });

  it('handles a leap day', () => {
    expect(transactionMonthKey('2024-02-29')).toBe('2024-02');
  });

  it('enumerateMonths is inclusive and crosses year boundaries', () => {
    const months = enumerateMonths({ year: 2025, month: 10 }, { year: 2026, month: 1 });
    expect(months.map(m => toMonthKey(m.year, m.month))).toEqual([
      '2025-11', '2025-12', '2026-01', '2026-02',
    ]);
  });

  it('enumerateMonths returns a single month when start === end', () => {
    expect(enumerateMonths({ year: 2026, month: 5 }, { year: 2026, month: 5 })).toHaveLength(1);
  });

  it('enumerateMonths returns [] when start is after end', () => {
    expect(enumerateMonths({ year: 2026, month: 5 }, { year: 2026, month: 2 })).toEqual([]);
  });
});

describe('buildSpendIndex + netSpentInMonth', () => {
  it('sums signed amounts per category per month', () => {
    const index = buildSpendIndex([
      tx({ amount: -50, date: '2026-01-05' }),
      tx({ amount: -30, date: '2026-01-20' }),
      tx({ amount: -10, date: '2026-02-01' }),
    ]);
    expect(netSpentInMonth(index, 'cat-1', '2026-01')).toBe(80);
    expect(netSpentInMonth(index, 'cat-1', '2026-02')).toBe(10);
  });

  it('nets refunds against spend (NET spending)', () => {
    const index = buildSpendIndex([
      tx({ amount: -100, date: '2026-01-05' }),
      tx({ amount: 30, date: '2026-01-10' }), // refund
    ]);
    expect(netSpentInMonth(index, 'cat-1', '2026-01')).toBe(70);
  });

  it('clamps a net inflow to 0 spend', () => {
    const index = buildSpendIndex([
      tx({ amount: -20, date: '2026-01-05' }),
      tx({ amount: 100, date: '2026-01-10' }),
    ]);
    expect(netSpentInMonth(index, 'cat-1', '2026-01')).toBe(0);
  });

  it('skips uncategorised transactions', () => {
    const index = buildSpendIndex([tx({ amount: -50, date: '2026-01-05', categoryId: null })]);
    expect(netSpentInMonth(index, 'cat-1', '2026-01')).toBe(0);
  });

  it('respects the account filter', () => {
    const txns = [
      tx({ amount: -50, date: '2026-01-05', accountId: 'acc-1' }),
      tx({ amount: -70, date: '2026-01-06', accountId: 'acc-2' }),
    ];
    expect(netSpentInMonth(buildSpendIndex(txns, ['acc-1']), 'cat-1', '2026-01')).toBe(50);
    expect(netSpentInMonth(buildSpendIndex(txns, ['acc-2']), 'cat-1', '2026-01')).toBe(70);
    expect(netSpentInMonth(buildSpendIndex(txns, []), 'cat-1', '2026-01')).toBe(120);
    expect(netSpentInMonth(buildSpendIndex(txns), 'cat-1', '2026-01')).toBe(120);
  });
});

describe('percentUsed + budgetStatusLevel', () => {
  it('percentUsed handles a zero/absent budget', () => {
    expect(percentUsed(50, 0)).toBe(100);
    expect(percentUsed(0, 0)).toBe(0);
    expect(percentUsed(50, 200)).toBe(25);
  });

  it('budgetStatusLevel thresholds are 75 / 90 / 100', () => {
    expect(budgetStatusLevel(74.9)).toBe('under');
    expect(budgetStatusLevel(75)).toBe('warning');
    expect(budgetStatusLevel(89.9)).toBe('warning');
    expect(budgetStatusLevel(90)).toBe('danger');
    expect(budgetStatusLevel(100)).toBe('danger');
    expect(budgetStatusLevel(100.01)).toBe('over');
  });
});

describe('calculateRangeBudgetStatus', () => {
  it('the mechanic example: one lumpy month is over, but the average month is under', () => {
    // $100/mo car budget; a single $400 mechanic bill in March, nothing else, over Jan–Jun.
    const index = buildSpendIndex([tx({ amount: -400, date: '2026-03-10', categoryId: 'car' })]);
    const months = enumerateMonths({ year: 2026, month: 0 }, { year: 2026, month: 5 });
    const status = calculateRangeBudgetStatus('car', 100, months, index, '2026-12'); // current month outside range

    expect(status.monthCount).toBe(6);
    expect(status.completeMonthCount).toBe(6);
    expect(status.totalSpent).toBe(400);
    expect(status.totalBudgeted).toBe(600);

    const march = status.months.find(m => m.monthKey === '2026-03')!;
    expect(march.spent).toBe(400);
    expect(march.status).toBe('over');

    expect(status.averageMonthlySpent).toBeCloseTo(400 / 6, 5);
    expect(status.averageStatus).toBe('under');
  });

  it('excludes the in-progress current month from the average', () => {
    const index = buildSpendIndex([
      tx({ amount: -100, date: '2026-01-05', categoryId: 'c' }),
      tx({ amount: -100, date: '2026-02-05', categoryId: 'c' }),
      tx({ amount: -10, date: '2026-03-02', categoryId: 'c' }), // partial current month
    ]);
    const months = enumerateMonths({ year: 2026, month: 0 }, { year: 2026, month: 2 });
    const status = calculateRangeBudgetStatus('c', 100, months, index, '2026-03');

    expect(status.completeMonthCount).toBe(2);
    // Average over Jan+Feb only = 100, NOT (100+100+10)/3 = 70.
    expect(status.averageMonthlySpent).toBe(100);
    expect(status.months.find(m => m.monthKey === '2026-03')!.isPartial).toBe(true);
  });

  it('falls back to the single month when the range is only the current month', () => {
    const index = buildSpendIndex([tx({ amount: -40, date: '2026-03-02', categoryId: 'c' })]);
    const months = enumerateMonths({ year: 2026, month: 2 }, { year: 2026, month: 2 });
    const status = calculateRangeBudgetStatus('c', 100, months, index, '2026-03');
    expect(status.completeMonthCount).toBe(0);
    expect(status.averageMonthlySpent).toBe(40);
  });

  it('excludes FUTURE months (and the current month) from the average', () => {
    // Jan..Jul each -100; Jul is the in-progress month; Aug..Dec are future/empty.
    const txns = [];
    for (let m = 0; m <= 6; m++) {
      txns.push(tx({ amount: -100, date: `2026-0${m + 1}-05`, categoryId: 'c' }));
    }
    const index = buildSpendIndex(txns);
    const months = enumerateMonths({ year: 2026, month: 0 }, { year: 2026, month: 11 });
    const status = calculateRangeBudgetStatus('c', 100, months, index, '2026-07');

    // Only Jan..Jun are complete — NOT diluted by Jul (partial) or Aug..Dec (future zeros).
    expect(status.completeMonthCount).toBe(6);
    expect(status.averageMonthlySpent).toBe(100);
    expect(status.months.find(m => m.monthKey === '2026-07')!.isPartial).toBe(true);
    expect(status.months.find(m => m.monthKey === '2026-08')!.isFuture).toBe(true);
  });
});

describe('calculateOverallAdherence', () => {
  it('aggregates totals and counts categories over budget', () => {
    const index = buildSpendIndex([
      tx({ amount: -120, date: '2026-01-05', categoryId: 'a' }), // over its $100
      tx({ amount: -50, date: '2026-01-05', categoryId: 'b' }), // under its $200
    ]);
    const months = enumerateMonths({ year: 2026, month: 0 }, { year: 2026, month: 0 });
    const budgets = [budget('a', 100), budget('b', 200)];
    const statuses = calculateAllRangeBudgetStatuses(budgets, months, index, '2026-12');
    const overall = calculateOverallAdherence(statuses);

    expect(overall.totalBudgeted).toBe(300);
    expect(overall.totalSpent).toBe(170);
    expect(overall.totalRemaining).toBe(130);
    expect(overall.overCount).toBe(1);
  });

  it('handles an empty status list', () => {
    expect(calculateOverallAdherence([])).toEqual({
      totalBudgeted: 0,
      totalSpent: 0,
      totalRemaining: 0,
      adherencePercent: 0,
      overCount: 0,
    });
  });
});

describe('recurring expenses', () => {
  it('monthlyEquivalent annualises by cadence', () => {
    const weekly = { description: 'X', averageAmount: -10, frequency: 7, occurrenceCount: 5, categoryId: null, lastDate: '2026-01-01' };
    expect(monthlyEquivalent(weekly)).toBeCloseTo(10 * (AVG_DAYS_PER_MONTH / 7), 5);
  });

  it('monthlyEquivalent guards against a non-positive frequency', () => {
    expect(monthlyEquivalent({ description: 'X', averageAmount: -10, frequency: 0, occurrenceCount: 3, categoryId: null, lastDate: '2026-01-01' })).toBe(0);
  });

  it('totalMonthlyRecurring sums monthly equivalents (weekly no longer undercounts)', () => {
    const items = [
      { description: 'Weekly', averageAmount: -10, frequency: 7, occurrenceCount: 5, categoryId: null, lastDate: '2026-01-01' },
      { description: 'Monthly', averageAmount: -50, frequency: 30, occurrenceCount: 5, categoryId: null, lastDate: '2026-01-01' },
    ];
    const expected = 10 * (AVG_DAYS_PER_MONTH / 7) + 50 * (AVG_DAYS_PER_MONTH / 30);
    expect(totalMonthlyRecurring(items)).toBeCloseTo(expected, 5);
  });

  it('detects a stable monthly subscription', () => {
    const txns = [
      tx({ amount: -15.99, date: '2026-01-03', description: 'NETFLIX' }),
      tx({ amount: -15.99, date: '2026-02-03', description: 'NETFLIX' }),
      tx({ amount: -15.99, date: '2026-03-03', description: 'NETFLIX' }),
    ];
    const recurring = detectRecurringExpenses(txns);
    expect(recurring).toHaveLength(1);
    expect(recurring[0].description).toBe('NETFLIX');
    expect(recurring[0].frequency).toBeGreaterThanOrEqual(28);
    expect(recurring[0].frequency).toBeLessThanOrEqual(31);
  });

  it('ignores groups below the minimum occurrence count', () => {
    const txns = [
      tx({ amount: -15.99, date: '2026-01-03', description: 'NETFLIX' }),
      tx({ amount: -15.99, date: '2026-02-03', description: 'NETFLIX' }),
    ];
    expect(detectRecurringExpenses(txns)).toHaveLength(0);
  });

  it('ignores wildly variable amounts', () => {
    const txns = [
      tx({ amount: -10, date: '2026-01-03', description: 'VAR' }),
      tx({ amount: -200, date: '2026-02-03', description: 'VAR' }),
      tx({ amount: -5, date: '2026-03-03', description: 'VAR' }),
    ];
    expect(detectRecurringExpenses(txns)).toHaveLength(0);
  });
});
