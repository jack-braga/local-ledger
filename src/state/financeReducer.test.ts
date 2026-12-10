import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppState } from '@/types/finance';
import { makeAccount, makeCategory, makeRule, makeState, makeTransaction, isoDate } from '@/test/factories';
import { createInitialState, DEFAULT_CURRENCY, FinanceAction, financeReducer, STATE_VERSION } from './financeReducer';

const NOW = new Date('2026-02-10T01:02:03.000Z');
const BEFORE = '2026-01-01T00:00:00.000Z';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

/** A small, fully-linked state: 2 accounts, 2 categories, rules, budgets, 4 transactions. */
function fixture() {
  const accA = makeAccount({ id: 'acc-a', name: 'Everyday' });
  const accB = makeAccount({ id: 'acc-b', name: 'Credit card' });
  const groceries = makeCategory({ id: 'cat-groc', name: 'Groceries' });
  const salary = makeCategory({ id: 'cat-sal', name: 'Salary' });
  const t1 = makeTransaction({ id: 't1', accountId: 'acc-a', categoryId: 'cat-groc', notes: 'weekly shop' });
  const t2 = makeTransaction({ id: 't2', accountId: 'acc-a', categoryId: 'cat-sal', amount: 3000 });
  const t3 = makeTransaction({ id: 't3', accountId: 'acc-b', categoryId: 'cat-groc' });
  const t4 = makeTransaction({ id: 't4', accountId: 'acc-b', categoryId: null });
  const r1 = makeRule({ id: 'r1', categoryId: 'cat-groc' });
  const r2 = makeRule({ id: 'r2', categoryId: 'cat-sal', pattern: 'payroll' });
  const r3 = makeRule({ id: 'r3', categoryId: 'cat-groc', pattern: 'coles' });
  const state = makeState({
    accounts: [accA, accB],
    categories: [groceries, salary],
    transactions: [t1, t2, t3, t4],
    rules: [r1, r2, r3],
    budgets: [
      { categoryId: 'cat-groc', monthlyAmount: 600 },
      { categoryId: 'cat-sal', monthlyAmount: 100 },
    ],
    lastModified: BEFORE,
  });
  return { state, accA, accB, groceries, salary, t1, t2, t3, t4, r1, r2, r3 };
}

const ids = (items: { id: string }[]) => items.map(i => i.id);

describe('createInitialState', () => {
  it('is empty with defaults and the injected timestamp', () => {
    expect(createInitialState(NOW)).toEqual({
      transactions: [],
      accounts: [],
      categories: [],
      rules: [],
      budgets: [],
      currency: DEFAULT_CURRENCY,
      version: STATE_VERSION,
      lastModified: NOW.toISOString(),
    });
  });
});

describe('no-op actions return the identical state object (no lastModified bump)', () => {
  const cases: [string, FinanceAction][] = [
    ['ADD_TRANSACTIONS with an empty list', { type: 'ADD_TRANSACTIONS', transactions: [] }],
    ['UPDATE_TRANSACTION for an unknown id', { type: 'UPDATE_TRANSACTION', id: 'nope', updates: { amount: 1 } }],
    ['UPDATE_TRANSACTIONS for unknown ids', { type: 'UPDATE_TRANSACTIONS', ids: ['x', 'y'], updates: { notes: 'n' } }],
    ['UPDATE_TRANSACTIONS with no ids', { type: 'UPDATE_TRANSACTIONS', ids: [], updates: { notes: 'n' } }],
    ['SET_TRANSACTION_CATEGORIES with no assignments', { type: 'SET_TRANSACTION_CATEGORIES', assignments: [] }],
    [
      'SET_TRANSACTION_CATEGORIES for unknown ids',
      { type: 'SET_TRANSACTION_CATEGORIES', assignments: [{ id: 'nope', categoryId: 'cat-groc' }] },
    ],
    ['DELETE_TRANSACTION for an unknown id', { type: 'DELETE_TRANSACTION', id: 'nope' }],
    ['DELETE_TRANSACTIONS for unknown ids', { type: 'DELETE_TRANSACTIONS', ids: ['nope'] }],
    ['DELETE_TRANSACTIONS with no ids', { type: 'DELETE_TRANSACTIONS', ids: [] }],
    ['MERGE_TRANSACTION for an unknown id', { type: 'MERGE_TRANSACTION', id: 'nope', csvData: { date: BEFORE, description: 'x' } }],
    ['UPDATE_ACCOUNT for an unknown id', { type: 'UPDATE_ACCOUNT', id: 'nope', updates: { name: 'x' } }],
    ['DELETE_ACCOUNT for an unknown id', { type: 'DELETE_ACCOUNT', id: 'nope' }],
    ['UPDATE_CATEGORY for an unknown id', { type: 'UPDATE_CATEGORY', id: 'nope', updates: { name: 'x' } }],
    ['DELETE_CATEGORY for an unknown id', { type: 'DELETE_CATEGORY', id: 'nope' }],
    ['UPDATE_RULE for an unknown id', { type: 'UPDATE_RULE', id: 'nope', updates: { pattern: 'x' } }],
    ['DELETE_RULE for an unknown id', { type: 'DELETE_RULE', id: 'nope' }],
    ['UPDATE_CURRENCY to the current currency', { type: 'UPDATE_CURRENCY', currency: 'AUD' }],
    ['DELETE_BUDGET for a category without a budget', { type: 'DELETE_BUDGET', categoryId: 'nope' }],
    ['an unknown action type', { type: 'NOT_A_REAL_ACTION' } as unknown as FinanceAction],
  ];

  it.each(cases)('%s', (_label, action) => {
    const { state } = fixture();
    const next = financeReducer(state, action);
    expect(next).toBe(state);
    expect(next.lastModified).toBe(BEFORE);
  });

  // Regression (fixed): REORDER_RULES always returns a new state, so a drag that drops a rule
  // back in place bumps lastModified and triggers a save, violating the
  // "actions that change nothing return the same state" invariant.
  it('REORDER_RULES with the current order', () => {
    const { state } = fixture();
    expect(financeReducer(state, { type: 'REORDER_RULES', ruleIds: ['r1', 'r2', 'r3'] })).toBe(state);
  });
});

describe('lastModified', () => {
  it('is stamped with the current time on every real change', () => {
    const { state } = fixture();
    const next = financeReducer(state, { type: 'UPDATE_CURRENCY', currency: 'EUR' });
    expect(next.lastModified).toBe(NOW.toISOString());
  });

  it('does not mutate the previous state', () => {
    const { state } = fixture();
    const snapshot = structuredClone(state);
    financeReducer(state, { type: 'DELETE_CATEGORY', id: 'cat-groc' });
    financeReducer(state, { type: 'DELETE_ACCOUNT', id: 'acc-a' });
    financeReducer(state, { type: 'UPDATE_TRANSACTIONS', ids: ['t1', 't2'], updates: { notes: 'x' } });
    financeReducer(state, { type: 'REORDER_RULES', ruleIds: ['r3'] });
    expect(state).toEqual(snapshot);
  });
});

describe('transactions', () => {
  it('ADD_TRANSACTIONS appends in order', () => {
    const { state } = fixture();
    const a = makeTransaction({ id: 'new-1' });
    const b = makeTransaction({ id: 'new-2' });
    const next = financeReducer(state, { type: 'ADD_TRANSACTIONS', transactions: [a, b] });
    expect(ids(next.transactions)).toEqual(['t1', 't2', 't3', 't4', 'new-1', 'new-2']);
    expect(next.transactions[4]).toBe(a);
  });

  it('UPDATE_TRANSACTION merges updates and keeps other transactions referentially identical', () => {
    const { state, t2, t3, t4 } = fixture();
    const next = financeReducer(state, { type: 'UPDATE_TRANSACTION', id: 't1', updates: { amount: -42, notes: 'edited' } });
    expect(next.transactions[0]).toMatchObject({ id: 't1', amount: -42, notes: 'edited', categoryId: 'cat-groc' });
    expect(next.transactions[1]).toBe(t2);
    expect(next.transactions[2]).toBe(t3);
    expect(next.transactions[3]).toBe(t4);
    // Unrelated slices are untouched.
    expect(next.accounts).toBe(state.accounts);
    expect(next.categories).toBe(state.categories);
    expect(next.rules).toBe(state.rules);
    expect(next.budgets).toBe(state.budgets);
  });

  it('UPDATE_TRANSACTION cannot change the id', () => {
    const { state } = fixture();
    const next = financeReducer(state, { type: 'UPDATE_TRANSACTION', id: 't1', updates: { id: 'hijack', description: 'X' } });
    expect(ids(next.transactions)).toEqual(['t1', 't2', 't3', 't4']);
    expect(next.transactions[0].description).toBe('X');
  });

  it('UPDATE_TRANSACTIONS applies the same update to many and cannot change ids', () => {
    const { state, t2, t4 } = fixture();
    const next = financeReducer(state, {
      type: 'UPDATE_TRANSACTIONS',
      ids: ['t1', 't3', 'unknown'],
      updates: { id: 'hijack', categoryId: 'cat-sal' },
    });
    expect(ids(next.transactions)).toEqual(['t1', 't2', 't3', 't4']);
    expect(next.transactions.map(t => t.categoryId)).toEqual(['cat-sal', 'cat-sal', 'cat-sal', null]);
    expect(next.transactions[1]).toBe(t2);
    expect(next.transactions[3]).toBe(t4);
  });

  it('SET_TRANSACTION_CATEGORIES sets a per-transaction category (including null)', () => {
    const { state, t2 } = fixture();
    const next = financeReducer(state, {
      type: 'SET_TRANSACTION_CATEGORIES',
      assignments: [
        { id: 't1', categoryId: null },
        { id: 't3', categoryId: 'cat-sal' },
        { id: 't4', categoryId: 'cat-groc' },
      ],
    });
    expect(next.transactions.map(t => t.categoryId)).toEqual([null, 'cat-sal', 'cat-sal', 'cat-groc']);
    expect(next.transactions[1]).toBe(t2);
  });

  it('DELETE_TRANSACTION removes one', () => {
    const { state } = fixture();
    const next = financeReducer(state, { type: 'DELETE_TRANSACTION', id: 't2' });
    expect(ids(next.transactions)).toEqual(['t1', 't3', 't4']);
  });

  it('DELETE_TRANSACTIONS removes many and ignores unknown ids', () => {
    const { state, t2, t4 } = fixture();
    const next = financeReducer(state, { type: 'DELETE_TRANSACTIONS', ids: ['t1', 't3', 'unknown'] });
    expect(next.transactions).toEqual([t2, t4]);
    expect(next.transactions[0]).toBe(t2);
  });

  it('MERGE_TRANSACTION takes date/description from the CSV but preserves category, notes, amount and account', () => {
    const { state } = fixture();
    const date = isoDate('2026-01-14');
    const next = financeReducer(state, {
      type: 'MERGE_TRANSACTION',
      id: 't1',
      csvData: { date, description: 'WOOLWORTHS 1234 SYDNEY' },
    });
    expect(next.transactions[0]).toEqual({
      ...state.transactions[0],
      date,
      description: 'WOOLWORTHS 1234 SYDNEY',
    });
    expect(next.transactions[0]).toMatchObject({ categoryId: 'cat-groc', notes: 'weekly shop', accountId: 'acc-a' });
  });
});

describe('accounts', () => {
  it('ADD_ACCOUNT appends', () => {
    const { state } = fixture();
    const acc = makeAccount({ id: 'acc-c' });
    const next = financeReducer(state, { type: 'ADD_ACCOUNT', account: acc });
    expect(ids(next.accounts)).toEqual(['acc-a', 'acc-b', 'acc-c']);
  });

  it('UPDATE_ACCOUNT merges updates, cannot change the id, keeps others identical', () => {
    const { state, accB } = fixture();
    const next = financeReducer(state, { type: 'UPDATE_ACCOUNT', id: 'acc-a', updates: { id: 'x', name: 'Renamed' } });
    expect(next.accounts[0]).toMatchObject({ id: 'acc-a', name: 'Renamed' });
    expect(next.accounts[1]).toBe(accB);
    expect(next.transactions).toBe(state.transactions);
  });

  it('DELETE_ACCOUNT removes the account and its transactions only', () => {
    const { state, t1, t2 } = fixture();
    const next = financeReducer(state, { type: 'DELETE_ACCOUNT', id: 'acc-b' });
    expect(ids(next.accounts)).toEqual(['acc-a']);
    expect(next.transactions).toEqual([t1, t2]);
    expect(next.transactions[0]).toBe(t1);
    expect(next.categories).toBe(state.categories);
  });

  it('DELETE_ACCOUNT with no transactions keeps the transactions array identical', () => {
    const { state } = fixture();
    const withEmpty = financeReducer(state, { type: 'ADD_ACCOUNT', account: makeAccount({ id: 'acc-empty' }) });
    const next = financeReducer(withEmpty, { type: 'DELETE_ACCOUNT', id: 'acc-empty' });
    expect(next.transactions).toBe(withEmpty.transactions);
  });
});

describe('categories', () => {
  it('ADD_CATEGORY appends', () => {
    const { state } = fixture();
    const next = financeReducer(state, { type: 'ADD_CATEGORY', category: makeCategory({ id: 'cat-new' }) });
    expect(ids(next.categories)).toEqual(['cat-groc', 'cat-sal', 'cat-new']);
  });

  it('UPDATE_CATEGORY merges updates and cannot change the id', () => {
    const { state, salary } = fixture();
    const next = financeReducer(state, { type: 'UPDATE_CATEGORY', id: 'cat-groc', updates: { id: 'x', name: 'Food' } });
    expect(next.categories[0]).toMatchObject({ id: 'cat-groc', name: 'Food' });
    expect(next.categories[1]).toBe(salary);
  });

  it('DELETE_CATEGORY un-categorises its transactions and removes its rules and budget', () => {
    const { state, t2, t4, r2 } = fixture();
    const next = financeReducer(state, { type: 'DELETE_CATEGORY', id: 'cat-groc' });
    expect(ids(next.categories)).toEqual(['cat-sal']);
    expect(next.transactions.map(t => t.categoryId)).toEqual([null, 'cat-sal', null, null]);
    expect(next.transactions[0].notes).toBe('weekly shop');
    expect(next.rules).toEqual([r2]);
    expect(next.budgets).toEqual([{ categoryId: 'cat-sal', monthlyAmount: 100 }]);
    // Transactions in other categories are untouched.
    expect(next.transactions[1]).toBe(t2);
    expect(next.transactions[3]).toBe(t4);
    // No dangling references remain.
    const remaining = new Set(next.categories.map(c => c.id));
    for (const t of next.transactions) if (t.categoryId) expect(remaining.has(t.categoryId)).toBe(true);
  });

  it('DELETE_CATEGORY with no references keeps other arrays identical', () => {
    const { state } = fixture();
    const withNew = financeReducer(state, { type: 'ADD_CATEGORY', category: makeCategory({ id: 'cat-unused' }) });
    const next = financeReducer(withNew, { type: 'DELETE_CATEGORY', id: 'cat-unused' });
    expect(next.transactions).toBe(withNew.transactions);
    expect(next.rules).toBe(withNew.rules);
    expect(next.budgets).toBe(withNew.budgets);
  });
});

describe('rules', () => {
  it('ADD_RULE appends', () => {
    const { state } = fixture();
    const next = financeReducer(state, { type: 'ADD_RULE', rule: makeRule({ id: 'r4' }) });
    expect(ids(next.rules)).toEqual(['r1', 'r2', 'r3', 'r4']);
  });

  it('UPDATE_RULE merges updates and cannot change the id', () => {
    const { state, r1, r3 } = fixture();
    const next = financeReducer(state, { type: 'UPDATE_RULE', id: 'r2', updates: { id: 'x', pattern: 'salary' } });
    expect(next.rules[1]).toMatchObject({ id: 'r2', pattern: 'salary' });
    expect(next.rules[0]).toBe(r1);
    expect(next.rules[2]).toBe(r3);
  });

  it('DELETE_RULE removes it', () => {
    const { state } = fixture();
    expect(ids(financeReducer(state, { type: 'DELETE_RULE', id: 'r2' }).rules)).toEqual(['r1', 'r3']);
  });

  it('REORDER_RULES applies the listed order', () => {
    const { state, r1 } = fixture();
    const next = financeReducer(state, { type: 'REORDER_RULES', ruleIds: ['r3', 'r1', 'r2'] });
    expect(ids(next.rules)).toEqual(['r3', 'r1', 'r2']);
    expect(next.rules[1]).toBe(r1);
  });

  it('REORDER_RULES keeps unlisted rules at the end in their relative order and ignores unknown ids', () => {
    const { state } = fixture();
    const next = financeReducer(state, { type: 'REORDER_RULES', ruleIds: ['ghost', 'r3'] });
    expect(ids(next.rules)).toEqual(['r3', 'r1', 'r2']);
  });

  it('REORDER_RULES never loses or duplicates rules', () => {
    const { state } = fixture();
    const next = financeReducer(state, { type: 'REORDER_RULES', ruleIds: [] });
    expect(ids(next.rules)).toEqual(['r1', 'r2', 'r3']);
  });
});

describe('currency and budgets', () => {
  it('UPDATE_CURRENCY changes the currency', () => {
    const { state } = fixture();
    expect(financeReducer(state, { type: 'UPDATE_CURRENCY', currency: 'USD' }).currency).toBe('USD');
  });

  it('SET_BUDGET inserts a new budget', () => {
    const { state } = fixture();
    const withCat = financeReducer(state, { type: 'ADD_CATEGORY', category: makeCategory({ id: 'cat-x' }) });
    const next = financeReducer(withCat, { type: 'SET_BUDGET', budget: { categoryId: 'cat-x', monthlyAmount: 50 } });
    expect(next.budgets).toEqual([
      { categoryId: 'cat-groc', monthlyAmount: 600 },
      { categoryId: 'cat-sal', monthlyAmount: 100 },
      { categoryId: 'cat-x', monthlyAmount: 50 },
    ]);
  });

  it('SET_BUDGET replaces an existing budget in place (upsert, no duplicate)', () => {
    const { state } = fixture();
    const next = financeReducer(state, { type: 'SET_BUDGET', budget: { categoryId: 'cat-groc', monthlyAmount: 750 } });
    expect(next.budgets).toEqual([
      { categoryId: 'cat-groc', monthlyAmount: 750 },
      { categoryId: 'cat-sal', monthlyAmount: 100 },
    ]);
    expect(next.budgets[1]).toBe(state.budgets[1]);
  });

  it('DELETE_BUDGET removes it', () => {
    const { state } = fixture();
    const next = financeReducer(state, { type: 'DELETE_BUDGET', categoryId: 'cat-sal' });
    expect(next.budgets).toEqual([{ categoryId: 'cat-groc', monthlyAmount: 600 }]);
  });
});

describe('IMPORT_STATE and RESET_STATE', () => {
  it('IMPORT_STATE replaces everything (with a fresh lastModified)', () => {
    const { state } = fixture();
    const imported: AppState = makeState({
      accounts: [makeAccount({ id: 'only' })],
      currency: 'NZD',
      lastModified: '2020-01-01T00:00:00.000Z',
    });
    const next = financeReducer(state, { type: 'IMPORT_STATE', state: imported });
    expect(next).toEqual({ ...imported, lastModified: NOW.toISOString() });
    expect(next).not.toBe(imported);
  });

  it('RESET_STATE returns an empty initial state stamped now', () => {
    const { state } = fixture();
    expect(financeReducer(state, { type: 'RESET_STATE' })).toEqual(createInitialState(NOW));
  });
});
