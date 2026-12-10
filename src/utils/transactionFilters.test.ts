import { describe, expect, it } from 'vitest';
import { Category } from '@/types/finance';
import { isoDate, makeAccount, makeCategory, makeTransaction } from '@/test/factories';
import {
  applyTransactionFilters,
  countActiveFilters,
  DEFAULT_FILTERS,
  pruneFilters,
  searchTransactions,
  sortByDateDesc,
  TransactionFilters,
  UNCATEGORIZED_FILTER_ID,
} from './transactionFilters';

const filters = (overrides: Partial<TransactionFilters> = {}): TransactionFilters => ({
  ...DEFAULT_FILTERS,
  dateRange: { startDate: null, endDate: null },
  ...overrides,
});

const ids = (txns: { id: string }[]) => txns.map(t => t.id);

describe('applyTransactionFilters', () => {
  const txns = [
    makeTransaction({ id: 'jan31', day: '2025-01-31', amount: -10, accountId: 'acc-1', categoryId: 'cat-food' }),
    // A manual entry late in the evening of the last day.
    makeTransaction({
      id: 'jan31-late',
      date: new Date(2025, 0, 31, 23, 30).toISOString(),
      amount: 2000,
      accountId: 'acc-2',
      categoryId: 'cat-salary',
    }),
    makeTransaction({ id: 'feb01', day: '2025-02-01', amount: -5, accountId: 'acc-1', categoryId: null }),
    makeTransaction({ id: 'jan01', day: '2025-01-01', amount: 0, accountId: 'acc-2', categoryId: null }),
    makeTransaction({ id: 'dec31', day: '2024-12-31', amount: -1, accountId: 'acc-1', categoryId: 'cat-food' }),
  ];

  it('default filters keep everything but still return a new array', () => {
    const out = applyTransactionFilters(txns, DEFAULT_FILTERS);
    expect(out).toEqual(txns);
    expect(out).not.toBe(txns);
  });

  it('date range is inclusive of the whole start and end days (local time)', () => {
    const out = applyTransactionFilters(
      txns,
      filters({ dateRange: { startDate: new Date(2025, 0, 1), endDate: new Date(2025, 0, 31) } }),
    );
    expect(ids(out)).toEqual(['jan31', 'jan31-late', 'jan01']);
  });

  it('ignores the time of day on the filter bounds', () => {
    const out = applyTransactionFilters(
      txns,
      filters({ dateRange: { startDate: new Date(2025, 0, 1, 18), endDate: new Date(2025, 0, 31, 0, 0) } }),
    );
    expect(ids(out)).toEqual(['jan31', 'jan31-late', 'jan01']);
  });

  it('supports one-sided date ranges', () => {
    expect(ids(applyTransactionFilters(txns, filters({ dateRange: { startDate: new Date(2025, 1, 1), endDate: null } })))).toEqual(['feb01']);
    expect(ids(applyTransactionFilters(txns, filters({ dateRange: { startDate: null, endDate: new Date(2024, 11, 31) } })))).toEqual(['dec31']);
  });

  it.each([
    [['INCOME'], ['jan31-late', 'jan01']], // amount 0 counts as income
    [['EXPENSE'], ['jan31', 'feb01', 'dec31']],
    [['INCOME', 'EXPENSE'], ['jan31', 'jan31-late', 'feb01', 'jan01', 'dec31']],
    [['all'], ['jan31', 'jan31-late', 'feb01', 'jan01', 'dec31']],
    [['all', 'INCOME'], ['jan31', 'jan31-late', 'feb01', 'jan01', 'dec31']],
    [[], ['jan31', 'jan31-late', 'feb01', 'jan01', 'dec31']],
  ])('transactionTypes %j', (transactionTypes, expected) => {
    expect(ids(applyTransactionFilters(txns, filters({ transactionTypes })))).toEqual(expected);
  });

  it('filters by account', () => {
    expect(ids(applyTransactionFilters(txns, filters({ accountIds: ['acc-2'] })))).toEqual(['jan31-late', 'jan01']);
    expect(ids(applyTransactionFilters(txns, filters({ accountIds: ['missing'] })))).toEqual([]);
  });

  it('filters by category', () => {
    expect(ids(applyTransactionFilters(txns, filters({ categoryIds: ['cat-food'] })))).toEqual(['jan31', 'dec31']);
  });

  it('UNCATEGORIZED_FILTER_ID alone matches only uncategorised transactions', () => {
    expect(ids(applyTransactionFilters(txns, filters({ categoryIds: [UNCATEGORIZED_FILTER_ID] })))).toEqual(['feb01', 'jan01']);
  });

  it('UNCATEGORIZED_FILTER_ID combined with a real category matches either', () => {
    expect(ids(applyTransactionFilters(txns, filters({ categoryIds: [UNCATEGORIZED_FILTER_ID, 'cat-salary'] })))).toEqual([
      'jan31-late',
      'feb01',
      'jan01',
    ]);
  });

  it('combines all filters with AND', () => {
    const out = applyTransactionFilters(
      txns,
      filters({
        dateRange: { startDate: new Date(2025, 0, 1), endDate: new Date(2025, 1, 28) },
        transactionTypes: ['EXPENSE'],
        accountIds: ['acc-1'],
        categoryIds: [UNCATEGORIZED_FILTER_ID],
      }),
    );
    expect(ids(out)).toEqual(['feb01']);
  });

  it('does not mutate the input', () => {
    const copy = [...txns];
    applyTransactionFilters(txns, filters({ accountIds: ['acc-1'] }));
    expect(txns).toEqual(copy);
  });
});

describe('searchTransactions', () => {
  const groceries = makeCategory({ id: 'cat-groc', name: 'Groceries' });
  const categoriesById = new Map<string, Category>([[groceries.id, groceries]]);
  const txns = [
    makeTransaction({ id: 'wool', description: 'WOOLWORTHS 1234 SYDNEY', amount: -12.5, categoryId: 'cat-groc' }),
    makeTransaction({ id: 'rent', description: 'Direct Debit RENT', amount: -1250, notes: 'March rent to landlord' }),
    makeTransaction({ id: 'pay', description: 'PAYROLL ACME', amount: 3000 }),
    makeTransaction({ id: 'small', description: 'BANK FEE', amount: -1.25 }),
  ];

  it.each([
    ['woolworths', ['wool']],
    ['WoolWorths', ['wool']],
    ['  payroll  ', ['pay']],
    ['landlord', ['rent']], // notes
    ['grocer', ['wool']], // category name via the map
    ['12.5', ['wool']], // matches -12.50
    ['12.50', ['wool']],
    ['$12.50', ['wool']],
    ['-12.5', ['wool']],
    ['1250', ['rent']],
    ['3000', ['pay']],
    ['1.25', ['small']],
    ['nothing matches this', []],
  ])('%j → %j', (query, expected) => {
    expect(ids(searchTransactions(txns, query, categoriesById))).toEqual(expected);
  });

  it('without a category map, category names are not searched', () => {
    expect(searchTransactions(txns, 'grocer')).toEqual([]);
  });

  it.each(['', '   '])('an empty query %j returns the input array unchanged', query => {
    expect(searchTransactions(txns, query)).toBe(txns);
  });
});

describe('sortByDateDesc', () => {
  it('sorts newest first, in place, returning the same array', () => {
    const txns = [
      makeTransaction({ id: 'a', day: '2025-01-02' }),
      makeTransaction({ id: 'b', day: '2025-03-01' }),
      makeTransaction({ id: 'c', day: '2024-12-31' }),
    ];
    const out = sortByDateDesc(txns);
    expect(out).toBe(txns);
    expect(ids(out)).toEqual(['b', 'a', 'c']);
  });

  it('orders by full timestamp within a day', () => {
    const txns = [
      makeTransaction({ id: 'midnight', date: isoDate('2025-01-31') }),
      makeTransaction({ id: 'evening', date: new Date(2025, 0, 31, 20).toISOString() }),
    ];
    expect(ids(sortByDateDesc(txns))).toEqual(['evening', 'midnight']);
  });
});

describe('pruneFilters', () => {
  const accounts = [makeAccount({ id: 'acc-1' })];
  const categories = [makeCategory({ id: 'cat-1' })];

  it('removes ids of deleted accounts and categories but keeps UNCATEGORIZED', () => {
    const f = filters({ accountIds: ['acc-1', 'acc-gone'], categoryIds: ['cat-gone', UNCATEGORIZED_FILTER_ID, 'cat-1'] });
    expect(pruneFilters(f, accounts, categories)).toEqual({
      ...f,
      accountIds: ['acc-1'],
      categoryIds: [UNCATEGORIZED_FILTER_ID, 'cat-1'],
    });
  });

  it('returns the same object when nothing is pruned', () => {
    const f = filters({ accountIds: ['acc-1'], categoryIds: [UNCATEGORIZED_FILTER_ID] });
    expect(pruneFilters(f, accounts, categories)).toBe(f);
    expect(pruneFilters(DEFAULT_FILTERS, [], [])).toBe(DEFAULT_FILTERS);
  });

  it('pruning everything resets to "all" (empty lists), never to "match nothing"', () => {
    const out = pruneFilters(filters({ accountIds: ['gone'], categoryIds: ['gone'] }), [], []);
    expect(out.accountIds).toEqual([]);
    expect(out.categoryIds).toEqual([]);
  });
});

describe('countActiveFilters', () => {
  it.each([
    [filters(), 0],
    [DEFAULT_FILTERS, 0],
    [filters({ dateRange: { startDate: new Date(2025, 0, 1), endDate: null } }), 1],
    [filters({ dateRange: { startDate: new Date(2025, 0, 1), endDate: new Date(2025, 0, 31) } }), 1],
    [filters({ transactionTypes: ['EXPENSE'] }), 1],
    [filters({ transactionTypes: ['all'] }), 0],
    [filters({ transactionTypes: [] }), 0],
    [filters({ accountIds: ['a', 'b'] }), 1],
    [filters({ categoryIds: [UNCATEGORIZED_FILTER_ID] }), 1],
    [
      filters({
        dateRange: { startDate: null, endDate: new Date(2025, 0, 31) },
        transactionTypes: ['INCOME'],
        accountIds: ['a'],
        categoryIds: ['c'],
      }),
      4,
    ],
  ])('%# → %s', (f, expected) => {
    expect(countActiveFilters(f)).toBe(expected);
  });
});
