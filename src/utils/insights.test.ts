import { describe, expect, it } from 'vitest';
import { categoryMovers, largestExpenses, monthToDateComparison, topMerchants, upcomingBills } from './insights';
import { makeTransaction as tx, isoDate } from '@/test/factories';
import { RecurringExpense } from '@/types/finance';

const NOW = new Date(2026, 3, 10, 15, 0); // 10 Apr 2026, mid-afternoon

describe('monthToDateComparison', () => {
  it('compares this month so far with previous months up to the same day', () => {
    const transactions = [
      // March: $100 by the 10th, $400 total
      tx({ day: '2026-03-05', amount: -100 }),
      tx({ day: '2026-03-20', amount: -300 }),
      // February: $200 by the 10th, $200 total
      tx({ day: '2026-02-10', amount: -200 }),
      // January: $0 by the 10th, $100 total
      tx({ day: '2026-01-25', amount: -100 }),
      // April so far: $150 (+ income, which is ignored)
      tx({ day: '2026-04-02', amount: -150 }),
      tx({ day: '2026-04-03', amount: 2000 }),
    ];
    const result = monthToDateComparison(transactions, NOW);
    expect(result.monthsCompared).toBe(3);
    expect(result.spentToDate).toBe(150);
    expect(result.typicalToDate).toBeCloseTo(100); // (100 + 200 + 0) / 3
    expect(result.typicalFullMonth).toBeCloseTo(700 / 3);
    expect(result.changePercent).toBeCloseTo(50);
  });

  it('only compares months on or after your first transaction', () => {
    const result = monthToDateComparison([tx({ day: '2026-03-05', amount: -100 }), tx({ day: '2026-04-01', amount: -50 })], NOW);
    expect(result.monthsCompared).toBe(1);
    expect(result.typicalToDate).toBe(100);
  });

  it('returns a null change with no history', () => {
    const result = monthToDateComparison([tx({ day: '2026-04-01', amount: -50 })], NOW);
    expect(result.monthsCompared).toBe(0);
    expect(result.changePercent).toBeNull();
  });

  it('clamps the comparison day for shorter months (31st vs February)', () => {
    const now = new Date(2026, 2, 31); // 31 Mar
    const result = monthToDateComparison([tx({ day: '2026-02-28', amount: -90 }), tx({ day: '2026-03-31', amount: -10 })], now, 1);
    expect(result.typicalToDate).toBe(90);
  });
});

describe('upcomingBills', () => {
  const bill = (overrides: Partial<RecurringExpense>): RecurringExpense => ({
    description: 'NETFLIX',
    averageAmount: -22.99,
    frequency: 30,
    occurrenceCount: 6,
    categoryId: 'subs',
    lastDate: isoDate('2026-03-15'),
    ...overrides,
  });

  it('projects the next due date within the horizon', () => {
    const [next] = upcomingBills([bill({})], NOW);
    expect(next.daysUntil).toBe(4); // 15 Mar + 30 days = 14 Apr
    expect(next.amount).toBeCloseTo(22.99);
  });

  it('skips bills beyond the horizon and series that look cancelled', () => {
    expect(upcomingBills([bill({ lastDate: isoDate('2026-04-01') })], NOW, 14)).toEqual([]); // due 1 May
    expect(upcomingBills([bill({ lastDate: isoDate('2025-12-01') })], NOW)).toEqual([]); // >2 cycles ago
  });

  it('rolls forward past missed due dates and sorts by soonest', () => {
    const weekly = bill({ description: 'GYM', frequency: 7, lastDate: isoDate('2026-04-01'), averageAmount: -15 });
    const result = upcomingBills([bill({}), weekly], NOW);
    // GYM's 8 Apr charge date has passed (no charge seen) → next is 15 Apr; NETFLIX is due 14 Apr.
    expect(result.map(b => [b.description, b.daysUntil])).toEqual([
      ['NETFLIX', 4],
      ['GYM', 5],
    ]);
  });
});

describe('categoryMovers', () => {
  it('surfaces the categories furthest from their usual pace, using net spend', () => {
    const transactions = [
      tx({ day: '2026-03-05', amount: -100, categoryId: 'food' }),
      tx({ day: '2026-04-05', amount: -300, categoryId: 'food' }), // +200 vs usual
      tx({ day: '2026-03-06', amount: -80, categoryId: 'fuel' }),
      tx({ day: '2026-04-06', amount: -10, categoryId: 'fuel' }), // −70 vs usual
      tx({ day: '2026-04-07', amount: -50, categoryId: 'shop' }),
      tx({ day: '2026-04-08', amount: 45, categoryId: 'shop' }), // refund → net 5, below threshold
    ];
    const result = categoryMovers(transactions, NOW, { lookbackMonths: 1 });
    expect(result.map(m => [m.categoryId, Math.round(m.delta)])).toEqual([
      ['food', 200],
      ['fuel', -70],
    ]);
  });

  it('returns nothing without history', () => {
    expect(categoryMovers([tx({ day: '2026-04-05', amount: -300 })], NOW)).toEqual([]);
  });
});

describe('largestExpenses / topMerchants', () => {
  const transactions = [
    tx({ day: '2026-04-01', amount: -500, description: 'RENT' }),
    tx({ day: '2026-04-02', amount: 3000, description: 'SALARY' }),
    tx({ day: '2026-04-03', amount: -60, description: 'WOOLWORTHS 1234 SYDNEY' }),
    tx({ day: '2026-04-05', amount: -70, description: 'WOOLWORTHS 9876 SYDNEY' }),
    tx({ day: '2026-04-04', amount: -5, description: 'CAFE' }),
  ];

  it('lists the biggest expenses first and ignores income', () => {
    expect(largestExpenses(transactions, 2).map(t => t.description)).toEqual(['RENT', 'WOOLWORTHS 9876 SYDNEY']);
  });

  it('groups merchants across store numbers, labelled by the latest description', () => {
    const [first, second] = topMerchants(transactions);
    expect(first).toMatchObject({ label: 'RENT', total: 500, count: 1 });
    expect(second).toMatchObject({ label: 'WOOLWORTHS 9876 SYDNEY', total: 130, count: 2 });
  });
});
