import { describe, expect, it } from 'vitest';
import { makeRule, makeTransaction } from '@/test/factories';
import {
  autoCategorizeTransaction,
  categorizeUncategorized,
  compilePattern,
  createMatcher,
  getTransactionType,
  isValidRegex,
  matchCategory,
  ruleMatches,
} from './categoryMatcher';

describe('getTransactionType', () => {
  it.each([
    [-0.01, 'EXPENSE'],
    [-100, 'EXPENSE'],
    [0, 'INCOME'],
    [0.01, 'INCOME'],
  ])('%s is %s', (amount, type) => {
    expect(getTransactionType(amount)).toBe(type);
  });
});

describe('isValidRegex', () => {
  it.each(['^WOOL', 'coles|aldi', '\\d{4}', ''])('accepts %j', p => expect(isValidRegex(p)).toBe(true));
  it.each(['([unclosed', '*abc', '[z-a]', '(?<'])('rejects %j', p => expect(isValidRegex(p)).toBe(false));
});

describe('compilePattern', () => {
  it.each([
    // pattern, matchType, caseSensitive, description, expected
    ['wool', 'contains', false, 'WOOLWORTHS 1234 SYDNEY', true],
    ['wool', 'contains', true, 'WOOLWORTHS 1234 SYDNEY', false],
    ['WOOL', 'contains', true, 'WOOLWORTHS 1234 SYDNEY', true],
    ['coles', 'contains', false, 'WOOLWORTHS', false],
    ['^wool', 'regex', false, 'WOOLWORTHS', true],
    ['^wool', 'regex', true, 'WOOLWORTHS', false],
    ['^wool', 'regex', false, 'MY WOOLWORTHS', false],
    ['coles|aldi', 'regex', false, 'ALDI STORES', true],
    // "contains" is literal: regex metacharacters are not special.
    ['a.c', 'contains', false, 'abc', false],
    ['a.c', 'contains', false, 'A.C PTY', true],
    ['a.c', 'regex', false, 'abc', true],
  ] as const)('%j (%s, caseSensitive=%s) vs %j → %s', (pattern, matchType, caseSensitive, description, expected) => {
    expect(compilePattern(pattern, matchType, caseSensitive)(description)).toBe(expected);
  });

  it('an empty pattern never matches', () => {
    expect(compilePattern('', 'contains')('anything')).toBe(false);
    expect(compilePattern('', 'regex')('anything')).toBe(false);
  });

  it('an invalid regex never matches and does not throw', () => {
    expect(() => compilePattern('([unclosed', 'regex')).not.toThrow();
    expect(compilePattern('([unclosed', 'regex')('([unclosed')).toBe(false);
  });

  it('a compiled regex gives the same answer on repeated calls (no lastIndex state)', () => {
    const test = compilePattern('wool', 'regex');
    expect([test('WOOL'), test('WOOL'), test('WOOL')]).toEqual([true, true, true]);
  });
});

describe('ruleMatches', () => {
  it('respects targetType', () => {
    const expenseRule = makeRule({ pattern: 'refund', targetType: 'EXPENSE' });
    const incomeRule = makeRule({ pattern: 'refund', targetType: 'INCOME' });
    const allRule = makeRule({ pattern: 'refund', targetType: 'ALL' });
    expect(ruleMatches(expenseRule, 'REFUND', -5)).toBe(true);
    expect(ruleMatches(expenseRule, 'REFUND', 5)).toBe(false);
    expect(ruleMatches(incomeRule, 'REFUND', 5)).toBe(true);
    expect(ruleMatches(incomeRule, 'REFUND', -5)).toBe(false);
    expect(ruleMatches(allRule, 'REFUND', 5)).toBe(true);
    expect(ruleMatches(allRule, 'REFUND', -5)).toBe(true);
  });

  it('treats an amount of 0 as INCOME', () => {
    expect(ruleMatches(makeRule({ pattern: 'x', targetType: 'INCOME' }), 'x', 0)).toBe(true);
    expect(ruleMatches(makeRule({ pattern: 'x', targetType: 'EXPENSE' }), 'x', 0)).toBe(false);
  });
});

describe('createMatcher', () => {
  const rules = [
    makeRule({ id: 'r-bad', pattern: '([unclosed', matchType: 'regex', categoryId: 'cat-bad' }),
    makeRule({ id: 'r-refund', pattern: 'woolworths', targetType: 'INCOME', categoryId: 'cat-refunds' }),
    makeRule({ id: 'r-wool', pattern: 'woolworths', categoryId: 'cat-groceries' }),
    makeRule({ id: 'r-wool-metro', pattern: 'woolworths metro', categoryId: 'cat-convenience' }),
    makeRule({ id: 'r-fuel', pattern: '^(bp|shell|caltex)\\b', matchType: 'regex', categoryId: 'cat-fuel' }),
  ];
  const match = createMatcher(rules);

  it('first matching rule wins (order matters, not specificity)', () => {
    expect(match('WOOLWORTHS METRO 123', -10)).toBe('cat-groceries');
    const reversed = createMatcher([rules[3], rules[2]]);
    expect(reversed('WOOLWORTHS METRO 123', -10)).toBe('cat-convenience');
  });

  it('skips rules whose targetType does not apply', () => {
    expect(match('WOOLWORTHS REFUND', 15)).toBe('cat-refunds');
    expect(match('WOOLWORTHS', -15)).toBe('cat-groceries');
  });

  it('matches regex rules case-insensitively by default', () => {
    expect(match('Shell Coles Express', -60)).toBe('cat-fuel');
    expect(match('SHELLHARBOUR CAFE', -6)).toBeNull();
  });

  it('an invalid regex rule never matches (even its own text) and does not break later rules', () => {
    expect(match('([unclosed', -1)).toBeNull();
    expect(match('BP CONNECT', -50)).toBe('cat-fuel');
  });

  it('returns null with no rules or no match', () => {
    expect(createMatcher([])('anything', -1)).toBeNull();
    expect(match('NETFLIX', -15.99)).toBeNull();
  });
});

describe('matchCategory', () => {
  const rules = [
    makeRule({ pattern: 'transfer', targetType: 'INCOME', categoryId: 'cat-in' }),
    makeRule({ pattern: 'transfer', targetType: 'EXPENSE', categoryId: 'cat-out' }),
  ];

  it('filters by the given transaction type', () => {
    expect(matchCategory('TRANSFER FROM SAVINGS', rules, 'INCOME')).toBe('cat-in');
    expect(matchCategory('TRANSFER TO SAVINGS', rules, 'EXPENSE')).toBe('cat-out');
    expect(matchCategory('SALARY', rules, 'INCOME')).toBeNull();
  });
});

describe('autoCategorizeTransaction', () => {
  it('uses the description and the sign of the amount', () => {
    const rules = [makeRule({ pattern: 'uber', targetType: 'EXPENSE', categoryId: 'cat-transport' })];
    expect(autoCategorizeTransaction({ description: 'UBER *TRIP', amount: -23.4 }, rules)).toBe('cat-transport');
    expect(autoCategorizeTransaction({ description: 'UBER *TRIP REFUND', amount: 23.4 }, rules)).toBeNull();
  });
});

describe('categorizeUncategorized', () => {
  const rules = [makeRule({ pattern: 'woolworths', categoryId: 'cat-groceries' })];

  it('assigns categories only to uncategorised matching transactions', () => {
    const txns = [
      makeTransaction({ id: 'a', description: 'WOOLWORTHS 1234', categoryId: null }),
      makeTransaction({ id: 'b', description: 'WOOLWORTHS 5678', categoryId: 'cat-manual' }),
      makeTransaction({ id: 'c', description: 'COLES', categoryId: null }),
      makeTransaction({ id: 'd', description: 'woolworths online', categoryId: null }),
    ];
    expect(categorizeUncategorized(txns, rules)).toEqual([
      { id: 'a', categoryId: 'cat-groceries' },
      { id: 'd', categoryId: 'cat-groceries' },
    ]);
  });

  it('never touches already-categorised transactions, even when another rule matches first', () => {
    const txns = [makeTransaction({ id: 'b', description: 'WOOLWORTHS', categoryId: 'cat-other' })];
    expect(categorizeUncategorized(txns, rules)).toEqual([]);
  });

  it('returns [] with no rules', () => {
    expect(categorizeUncategorized([makeTransaction({ description: 'WOOLWORTHS' })], [])).toEqual([]);
  });

  it('does not mutate the input', () => {
    const txns = [makeTransaction({ id: 'a', description: 'WOOLWORTHS' })];
    categorizeUncategorized(txns, rules);
    expect(txns[0].categoryId).toBeNull();
  });
});
