import { startOfDay, endOfDay } from 'date-fns';
import { Account, Category, Transaction } from '@/types/finance';
import { compareIsoDesc } from '@/lib/dates';
import { getTransactionType } from './categoryMatcher';

/** Pseudo category id used in `categoryIds` to match transactions with no category. */
export const UNCATEGORIZED_FILTER_ID = '__uncategorized__';

export interface TransactionFilters {
  dateRange: {
    startDate: Date | null;
    endDate: Date | null;
  };
  transactionTypes: string[]; // 'INCOME', 'EXPENSE', or 'all'
  accountIds: string[]; // empty array means all accounts
  categoryIds: string[]; // empty array means all categories; may include UNCATEGORIZED_FILTER_ID
}

export const DEFAULT_FILTERS: TransactionFilters = {
  dateRange: { startDate: null, endDate: null },
  transactionTypes: ['all'],
  accountIds: [],
  categoryIds: [],
};

/**
 * Apply the shared (cross-page) filters. Always returns a new array, so callers
 * may sort it in place.
 */
export function applyTransactionFilters(
  transactions: Transaction[],
  filters: TransactionFilters,
): Transaction[] {
  const start = filters.dateRange.startDate ? startOfDay(filters.dateRange.startDate).getTime() : null;
  const end = filters.dateRange.endDate ? endOfDay(filters.dateRange.endDate).getTime() : null;
  const types =
    filters.transactionTypes.length > 0 && !filters.transactionTypes.includes('all')
      ? new Set(filters.transactionTypes)
      : null;
  const accounts = filters.accountIds.length > 0 ? new Set(filters.accountIds) : null;
  const categories = filters.categoryIds.length > 0 ? new Set(filters.categoryIds) : null;
  const includeUncategorized = categories?.has(UNCATEGORIZED_FILTER_ID) ?? false;

  return transactions.filter(t => {
    if (start !== null || end !== null) {
      const time = Date.parse(t.date);
      if (start !== null && time < start) return false;
      if (end !== null && time > end) return false;
    }
    if (types && !types.has(getTransactionType(t.amount))) return false;
    if (accounts && !accounts.has(t.accountId)) return false;
    if (categories) {
      if (!t.categoryId) return includeUncategorized;
      if (!categories.has(t.categoryId)) return false;
    }
    return true;
  });
}

/**
 * Free-text search over description, notes, category name and amount.
 * Numeric queries also match the amount ("12.5" finds $12.50 and -$12.50).
 */
export function searchTransactions(
  transactions: Transaction[],
  query: string,
  categoriesById?: Map<string, Category>,
): Transaction[] {
  const q = query.trim().toLowerCase();
  if (!q) return transactions;
  const numeric = /^-?\$?\d+(\.\d+)?$/.test(q) ? q.replace(/[$-]/g, '') : null;
  return transactions.filter(t => {
    if (t.description.toLowerCase().includes(q)) return true;
    if (t.notes?.toLowerCase().includes(q)) return true;
    if (t.categoryId && categoriesById?.get(t.categoryId)?.name.toLowerCase().includes(q)) return true;
    if (numeric !== null && Math.abs(t.amount).toFixed(2).startsWith(numeric)) return true;
    return false;
  });
}

/** Newest first. Sorts in place and returns the same array. */
export function sortByDateDesc(transactions: Transaction[]): Transaction[] {
  return transactions.sort((a, b) => compareIsoDesc(a.date, b.date));
}

/**
 * Drop filter ids that no longer exist (deleted accounts/categories), so a
 * stale persisted filter can't silently hide everything.
 */
export function pruneFilters(
  filters: TransactionFilters,
  accounts: Account[],
  categories: Category[],
): TransactionFilters {
  const accountIds = new Set(accounts.map(a => a.id));
  const categoryIds = new Set(categories.map(c => c.id));
  categoryIds.add(UNCATEGORIZED_FILTER_ID);
  const nextAccounts = filters.accountIds.filter(id => accountIds.has(id));
  const nextCategories = filters.categoryIds.filter(id => categoryIds.has(id));
  if (nextAccounts.length === filters.accountIds.length && nextCategories.length === filters.categoryIds.length) {
    return filters;
  }
  return { ...filters, accountIds: nextAccounts, categoryIds: nextCategories };
}

export function countActiveFilters(filters: TransactionFilters): number {
  let count = 0;
  if (filters.dateRange.startDate !== null || filters.dateRange.endDate !== null) count++;
  if (filters.transactionTypes.length > 0 && !filters.transactionTypes.includes('all')) count++;
  if (filters.accountIds.length > 0) count++;
  if (filters.categoryIds.length > 0) count++;
  return count;
}
