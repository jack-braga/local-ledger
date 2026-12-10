import { describe, expect, it } from 'vitest';
import { AppState } from '@/types/finance';
import { isoDate, makeAccount, makeCategory, makeRule, makeState, makeTransaction } from '@/test/factories';
import { InvalidStateError, parseAppState, parseAppStateJson } from './appState';

const NOW = new Date('2026-02-10T00:00:00.000Z');

/** A valid state exercising every optional field. */
function fullState(): AppState {
  return makeState({
    accounts: [
      makeAccount({ id: 'acc-1', name: 'Everyday', color: '#3b82f6', bankId: 'CBA', institution: 'CommBank' }),
      makeAccount({ id: 'acc-2', name: 'Card', color: '#ef4444', bankId: 'CBA_CC' }),
    ],
    categories: [
      makeCategory({ id: 'cat-1', name: 'Groceries', color: '#22c55e', icon: 'cart' }),
      makeCategory({ id: 'cat-2', name: 'Salary' }),
    ],
    transactions: [
      makeTransaction({
        id: 't1',
        day: '2025-01-31',
        accountId: 'acc-1',
        categoryId: 'cat-1',
        amount: -5.26,
        notes: 'milk',
        originalData: { '0': '31/01/2025', '1': '-5.26' },
      }),
      makeTransaction({ id: 't2', day: '2025-02-01', accountId: 'acc-2', amount: 212.62, isManualEntry: true, currency: 'USD' }),
    ],
    rules: [
      makeRule({ id: 'r1', categoryId: 'cat-1', matchType: 'regex', pattern: '^WOOL', caseSensitive: true, targetType: 'EXPENSE' }),
      makeRule({ id: 'r2', categoryId: 'cat-2', pattern: 'payroll', targetType: 'INCOME' }),
    ],
    budgets: [{ categoryId: 'cat-1', monthlyAmount: 600 }],
    currency: 'AUD',
    version: '1.0.0',
    lastModified: '2026-01-05T03:04:05.000Z',
  });
}

describe('parseAppState: root validation', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a number', 42],
    ['a string', 'hello'],
    ['an array', [{ transactions: [] }]],
  ])('rejects %s with InvalidStateError', (_label, raw) => {
    expect(() => parseAppState(raw, NOW)).toThrow(InvalidStateError);
    expect(() => parseAppState(raw, NOW)).toThrow(/expected a JSON object/);
  });

  it.each([
    ['an empty object', {}],
    ['an unrelated object', { name: 'package.json', version: '1.0.0', currency: 'AUD' }],
  ])('rejects %s that has none of the known keys', (_label, raw) => {
    expect(() => parseAppState(raw, NOW)).toThrow(InvalidStateError);
    expect(() => parseAppState(raw, NOW)).toThrow(/does not look like a Local Ledger backup/);
  });

  it('InvalidStateError is a named Error', () => {
    const err = new InvalidStateError('x');
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('InvalidStateError');
  });

  it.each(['transactions', 'accounts', 'categories', 'rules', 'budgets'])('accepts an object with only "%s"', key => {
    const { state, warnings } = parseAppState({ [key]: [] }, NOW);
    expect(warnings).toEqual([]);
    expect(state).toEqual({
      transactions: [],
      accounts: [],
      categories: [],
      rules: [],
      budgets: [],
      currency: 'AUD',
      version: '1.0.0',
      lastModified: NOW.toISOString(),
    });
  });

  it('warns (but does not throw) when a known key is not a list', () => {
    const { state, warnings } = parseAppState({ transactions: 'oops', accounts: [] }, NOW);
    expect(state.transactions).toEqual([]);
    expect(warnings).toEqual(['"transactions" was not a list and was ignored.']);
  });
});

describe('parseAppStateJson', () => {
  it.each(['', 'not json', '{"transactions": [', "{'single': 'quotes'}"])('rejects invalid JSON %j', text => {
    expect(() => parseAppStateJson(text)).toThrow(InvalidStateError);
    expect(() => parseAppStateJson(text)).toThrow('This file is not valid JSON.');
  });

  it('rejects valid JSON that is not app data', () => {
    expect(() => parseAppStateJson('[]')).toThrow(InvalidStateError);
    expect(() => parseAppStateJson('{"foo": 1}')).toThrow(/Local Ledger backup/);
    expect(() => parseAppStateJson('null')).toThrow(InvalidStateError);
  });

  it('round-trips a valid state losslessly', () => {
    const state = fullState();
    const { state: parsed, warnings } = parseAppStateJson(JSON.stringify(state));
    expect(warnings).toEqual([]);
    expect(parsed).toStrictEqual(state);
  });
});

describe('parseAppState: lossless for valid data', () => {
  it('deep-equals the input and produces no warnings', () => {
    const state = fullState();
    const { state: parsed, warnings } = parseAppState(structuredClone(state), NOW);
    expect(warnings).toEqual([]);
    expect(parsed).toStrictEqual(state);
  });
});

describe('parseAppState: transaction repair', () => {
  const account = { id: 'acc-1', name: 'Everyday', color: '#3b82f6' };

  it('drops transactions missing a valid date, amount or account, with one summary warning', () => {
    const good = makeTransaction({ id: 'ok', accountId: 'acc-1' });
    const { state, warnings } = parseAppState(
      {
        accounts: [account],
        transactions: [
          good,
          { ...good, id: 'no-date', date: undefined },
          { ...good, id: 'bad-date', date: 'not a date' },
          { ...good, id: 'no-amount', amount: undefined },
          { ...good, id: 'nan-amount', amount: 'abc' },
          { ...good, id: 'inf-amount', amount: Infinity },
          { ...good, id: 'no-account', accountId: undefined },
          { ...good, id: 'empty-account', accountId: '' },
          null,
          'string row',
        ],
      },
      NOW,
    );
    expect(state.transactions.map(t => t.id)).toEqual(['ok']);
    expect(warnings).toEqual(['Dropped 9 transaction(s) missing a valid date, amount or account.']);
  });

  it('coerces numeric-string amounts', () => {
    const { state } = parseAppState(
      { accounts: [account], transactions: [{ ...makeTransaction({ accountId: 'acc-1' }), amount: '-12.50' }] },
      NOW,
    );
    expect(state.transactions[0].amount).toBe(-12.5);
  });

  it('canonicalises dates to toISOString() form', () => {
    const { state } = parseAppState(
      {
        accounts: [account],
        transactions: [{ ...makeTransaction({ accountId: 'acc-1' }), date: '2025-01-31T00:00:00+11:00' }],
      },
      NOW,
    );
    expect(state.transactions[0].date).toBe(isoDate('2025-01-31'));
  });

  it('fills in defaults for missing optional fields', () => {
    const { state } = parseAppState(
      { currency: 'NZD', accounts: [account], transactions: [{ date: isoDate('2025-01-31'), amount: 1, accountId: 'acc-1' }] },
      NOW,
    );
    const [t] = state.transactions;
    expect(t.id).toMatch(/^txn-/);
    expect(t).toMatchObject({ description: '', currency: 'NZD', categoryId: null, isManualEntry: false });
    expect(t).not.toHaveProperty('notes');
    expect(t).not.toHaveProperty('originalData');
  });

  it('stringifies originalData values', () => {
    const { state } = parseAppState(
      {
        accounts: [account],
        transactions: [{ ...makeTransaction({ accountId: 'acc-1' }), originalData: { a: 1, b: null, c: 'x' } }],
      },
      NOW,
    );
    expect(state.transactions[0].originalData).toEqual({ a: '1', b: '', c: 'x' });
  });

  it('keeps the first of duplicate ids and gives later ones a fresh id', () => {
    const { state } = parseAppState(
      {
        accounts: [account],
        transactions: [
          makeTransaction({ id: 'dup', accountId: 'acc-1', description: 'first' }),
          makeTransaction({ id: 'dup', accountId: 'acc-1', description: 'second' }),
        ],
      },
      NOW,
    );
    expect(state.transactions).toHaveLength(2);
    expect(state.transactions[0]).toMatchObject({ id: 'dup', description: 'first' });
    expect(state.transactions[1].id).not.toBe('dup');
    expect(state.transactions[1].id).toMatch(/^txn-/);
    expect(state.transactions[1].description).toBe('second');
  });

  it('dedupes account and category ids too', () => {
    const { state } = parseAppState(
      {
        accounts: [account, { ...account, name: 'Copy' }],
        categories: [
          { id: 'c', name: 'A' },
          { id: 'c', name: 'B' },
        ],
      },
      NOW,
    );
    expect(new Set(state.accounts.map(a => a.id)).size).toBe(2);
    expect(state.accounts[0].id).toBe('acc-1');
    expect(new Set(state.categories.map(c => c.id)).size).toBe(2);
    expect(state.categories[0].id).toBe('c');
  });

  it('clears dangling categoryIds with a warning', () => {
    const { state, warnings } = parseAppState(
      {
        accounts: [account],
        categories: [{ id: 'cat-1', name: 'Groceries' }],
        transactions: [
          makeTransaction({ id: 'a', accountId: 'acc-1', categoryId: 'cat-1' }),
          makeTransaction({ id: 'b', accountId: 'acc-1', categoryId: 'deleted' }),
          makeTransaction({ id: 'c', accountId: 'acc-1', categoryId: 'deleted-too' }),
        ],
      },
      NOW,
    );
    expect(state.transactions.map(t => t.categoryId)).toEqual(['cat-1', null, null]);
    expect(warnings).toEqual(['2 transaction(s) referenced a deleted category and are now uncategorised.']);
  });

  it('creates "Recovered account" placeholders for orphan accountIds', () => {
    const { state, warnings } = parseAppState(
      {
        accounts: [account],
        transactions: [
          makeTransaction({ id: 'a', accountId: 'acc-1' }),
          makeTransaction({ id: 'b', accountId: 'gone' }),
          makeTransaction({ id: 'c', accountId: 'gone' }),
        ],
      },
      NOW,
    );
    expect(state.accounts.map(a => [a.id, a.name])).toEqual([
      ['acc-1', 'Everyday'],
      ['gone', 'Recovered account'],
    ]);
    expect(state.transactions).toHaveLength(3);
    expect(warnings).toEqual(['Created 1 placeholder account(s) for transactions whose account was deleted.']);
  });

  it('numbers placeholders when several accounts are missing', () => {
    const { state } = parseAppState(
      {
        transactions: [makeTransaction({ accountId: 'x' }), makeTransaction({ accountId: 'y' })],
      },
      NOW,
    );
    expect(state.accounts.map(a => [a.id, a.name])).toEqual([
      ['x', 'Recovered account 1'],
      ['y', 'Recovered account 2'],
    ]);
  });
});

describe('parseAppState: accounts, categories, rules, budgets', () => {
  it('drops accounts and categories without a name', () => {
    const { state, warnings } = parseAppState(
      {
        accounts: [{ id: 'a', name: 'Ok' }, { id: 'b', name: '  ' }, { id: 'c' }, 7],
        categories: [{ id: 'x', name: 'Ok' }, { id: 'y' }],
      },
      NOW,
    );
    expect(state.accounts.map(a => a.id)).toEqual(['a']);
    expect(state.categories.map(c => c.id)).toEqual(['x']);
    expect(warnings).toEqual(['Dropped 3 invalid account(s).', 'Dropped 1 invalid category.']);
  });

  it('trims names, defaults a missing colour and drops an unknown bankId', () => {
    const { state } = parseAppState({ accounts: [{ id: 'a', name: '  Everyday ', bankId: 'WESTPAC' }] }, NOW);
    expect(state.accounts[0]).toStrictEqual({ id: 'a', name: 'Everyday', color: '#64748b' });
  });

  // Regression (fixed): src/state/appState.ts:86 — `color && isHexColor(color) ? color : color || FALLBACK_COLOR`
  // reduces to `color || FALLBACK_COLOR`, so the hex check is dead and a non-hex colour
  // ("red", "hsl(...)") is kept even though `<input type="color">` can only edit #rrggbb.
  it('replaces a non-#rrggbb account colour with the fallback', () => {
    const { state } = parseAppState({ accounts: [{ id: 'a', name: 'A', color: 'red' }] }, NOW);
    expect(state.accounts[0].color).toBe('#64748b');
  });

  it('drops rules and budgets for missing categories', () => {
    const { state, warnings } = parseAppState(
      {
        categories: [{ id: 'cat-1', name: 'Groceries' }],
        rules: [makeRule({ id: 'keep', categoryId: 'cat-1' }), makeRule({ id: 'drop', categoryId: 'gone' })],
        budgets: [
          { categoryId: 'cat-1', monthlyAmount: 500 },
          { categoryId: 'gone', monthlyAmount: 100 },
        ],
      },
      NOW,
    );
    expect(state.rules.map(r => r.id)).toEqual(['keep']);
    expect(state.budgets).toEqual([{ categoryId: 'cat-1', monthlyAmount: 500 }]);
    expect(warnings).toEqual(['Dropped 1 invalid rule(s).', 'Dropped 1 invalid budget(s).']);
  });

  it('keeps rules with an invalid regex (the matcher treats them as never-matching)', () => {
    const { state, warnings } = parseAppState(
      {
        categories: [{ id: 'cat-1', name: 'Groceries' }],
        rules: [makeRule({ id: 'bad-regex', categoryId: 'cat-1', matchType: 'regex', pattern: '([unclosed' })],
      },
      NOW,
    );
    expect(state.rules.map(r => r.id)).toEqual(['bad-regex']);
    expect(warnings).toEqual([]);
  });

  it('drops rules with an empty pattern or unknown matchType, and defaults targetType', () => {
    const { state } = parseAppState(
      {
        categories: [{ id: 'cat-1', name: 'G' }],
        rules: [
          { id: 'a', matchType: 'contains', pattern: '', categoryId: 'cat-1' },
          { id: 'b', matchType: 'glob', pattern: 'x', categoryId: 'cat-1' },
          { id: 'c', matchType: 'contains', pattern: 'x', categoryId: 'cat-1', targetType: 'BOGUS', caseSensitive: 'yes' },
        ],
      },
      NOW,
    );
    expect(state.rules).toStrictEqual([{ id: 'c', matchType: 'contains', pattern: 'x', categoryId: 'cat-1', targetType: 'ALL' }]);
  });

  it('drops non-positive or non-numeric budgets, coerces numeric strings, and keeps one per category', () => {
    const { state } = parseAppState(
      {
        categories: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
          { id: 'c', name: 'C' },
        ],
        budgets: [
          { categoryId: 'a', monthlyAmount: 0 },
          { categoryId: 'b', monthlyAmount: -5 },
          { categoryId: 'c', monthlyAmount: 'lots' },
          { categoryId: 'a', monthlyAmount: '250' },
          { categoryId: 'a', monthlyAmount: 300 },
        ],
      },
      NOW,
    );
    expect(state.budgets).toEqual([{ categoryId: 'a', monthlyAmount: 300 }]);
  });
});

describe('parseAppState: root fields', () => {
  it('defaults currency, version and lastModified', () => {
    const { state } = parseAppState({ transactions: [], currency: 42, version: '', lastModified: 'garbage' }, NOW);
    expect(state.currency).toBe('AUD');
    expect(state.version).toBe('1.0.0');
    expect(state.lastModified).toBe(NOW.toISOString());
  });

  it('keeps a stored currency and uses it for transactions without one', () => {
    const { state } = parseAppState(
      { currency: 'EUR', transactions: [{ date: isoDate('2025-01-01'), amount: 1, accountId: 'x' }] },
      NOW,
    );
    expect(state.currency).toBe('EUR');
    expect(state.transactions[0].currency).toBe('EUR');
  });
});
