import { Account, AppState, Category, CategoryRule, Transaction } from '@/types/finance';

/**
 * Test-data builders. Use these instead of hand-writing full objects so tests
 * only state what they care about, and survive new optional fields.
 */

let seq = 0;
const nextId = (prefix: string) => `${prefix}-${++seq}`;

/** Local-midnight ISO for a `yyyy-MM-dd` civil date — the same shape the app stores. */
export function isoDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toISOString();
}

export function makeTransaction(overrides: Partial<Transaction> & { day?: string } = {}): Transaction {
  const { day, ...rest } = overrides;
  return {
    id: nextId('txn'),
    date: isoDate(day ?? '2026-01-15'),
    description: 'TEST MERCHANT',
    amount: -10,
    currency: 'AUD',
    categoryId: null,
    accountId: 'acc-1',
    isManualEntry: false,
    ...rest,
  };
}

export function makeAccount(overrides: Partial<Account> = {}): Account {
  return { id: nextId('acc'), name: 'Everyday', color: '#3b82f6', bankId: 'OTHER', ...overrides };
}

export function makeCategory(overrides: Partial<Category> = {}): Category {
  return { id: nextId('cat'), name: 'Groceries', color: '#22c55e', ...overrides };
}

export function makeRule(overrides: Partial<CategoryRule> = {}): CategoryRule {
  return {
    id: nextId('rule'),
    matchType: 'contains',
    pattern: 'woolworths',
    categoryId: 'cat-groceries',
    targetType: 'ALL',
    ...overrides,
  };
}

export function makeState(overrides: Partial<AppState> = {}): AppState {
  return {
    transactions: [],
    accounts: [],
    categories: [],
    rules: [],
    budgets: [],
    currency: 'AUD',
    version: '1.0.0',
    lastModified: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
