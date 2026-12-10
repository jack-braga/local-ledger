import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS, TransactionFilters, UNCATEGORIZED_FILTER_ID } from '@/utils/transactionFilters';
import { deserializeFilters, serializeFilters } from './UIPreferencesContext';

type Stored = Parameters<typeof deserializeFilters>[0];

describe('serializeFilters / deserializeFilters', () => {
  it('round-trips through JSON (as persisted in localStorage)', () => {
    const filters: TransactionFilters = {
      dateRange: { startDate: new Date(2025, 0, 1), endDate: new Date(2025, 0, 31, 23, 59, 59, 999) },
      transactionTypes: ['EXPENSE'],
      accountIds: ['acc-1', 'acc-2'],
      categoryIds: [UNCATEGORIZED_FILTER_ID, 'cat-1'],
    };
    const restored = deserializeFilters(JSON.parse(JSON.stringify(serializeFilters(filters))));
    expect(restored).toEqual(filters);
    expect(restored.dateRange.startDate?.getTime()).toBe(filters.dateRange.startDate?.getTime());
  });

  it('serialises dates as ISO strings and null as null', () => {
    expect(serializeFilters(DEFAULT_FILTERS)).toEqual({
      dateRange: { startDate: null, endDate: null },
      transactionTypes: ['all'],
      accountIds: [],
      categoryIds: [],
    });
    expect(serializeFilters({ ...DEFAULT_FILTERS, dateRange: { startDate: new Date(2025, 0, 1), endDate: null } }).dateRange).toEqual({
      startDate: '2024-12-31T13:00:00.000Z',
      endDate: null,
    });
  });

  it('round-trips the default filters', () => {
    expect(deserializeFilters(serializeFilters(DEFAULT_FILTERS))).toEqual(DEFAULT_FILTERS);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'corrupt' as unknown as Stored],
    ['a number', 42 as unknown as Stored],
  ])('%s → defaults', (_label, stored) => {
    expect(deserializeFilters(stored)).toEqual(DEFAULT_FILTERS);
  });

  it('an empty object → defaults', () => {
    expect(deserializeFilters({})).toEqual(DEFAULT_FILTERS);
  });

  it('fills missing arrays with defaults (older/partial shapes)', () => {
    expect(deserializeFilters({ accountIds: ['acc-1'] })).toEqual({ ...DEFAULT_FILTERS, accountIds: ['acc-1'] });
  });

  it('tolerates wrong types and drops non-string entries', () => {
    const stored = {
      dateRange: { startDate: 'not a date', endDate: 12345 },
      transactionTypes: 'EXPENSE',
      accountIds: ['acc-1', 7, null, 'acc-2'],
      categoryIds: { 0: 'cat-1' },
    } as unknown as Stored;
    expect(deserializeFilters(stored)).toEqual({
      dateRange: { startDate: null, endDate: null },
      transactionTypes: ['all'],
      accountIds: ['acc-1', 'acc-2'],
      categoryIds: [],
    });
  });

  it('a null dateRange or empty transactionTypes falls back to defaults', () => {
    const stored = { dateRange: null, transactionTypes: [] } as unknown as Stored;
    expect(deserializeFilters(stored)).toEqual(DEFAULT_FILTERS);
  });

  it('keeps a valid one-sided date range', () => {
    const out = deserializeFilters({ dateRange: { startDate: null, endDate: '2025-01-31T12:59:59.999Z' } });
    expect(out.dateRange.startDate).toBeNull();
    expect(out.dateRange.endDate?.toISOString()).toBe('2025-01-31T12:59:59.999Z');
  });

  it('returns fresh arrays (no aliasing of the stored object)', () => {
    const stored = { accountIds: ['a'], categoryIds: ['c'], transactionTypes: ['INCOME'] };
    const out = deserializeFilters(stored);
    out.accountIds.push('mutated');
    expect(stored.accountIds).toEqual(['a']);
  });
});
