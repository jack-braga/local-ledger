import { describe, expect, it } from 'vitest';
import {
  buildSimilarityIndex,
  findSimilarTransactions,
  merchantKey,
  merchantTokens,
  suggestCategory,
  tokenSimilarity,
} from './similarTransactions';
import { makeTransaction } from '@/test/factories';

describe('merchantTokens', () => {
  it.each([
    ['WOOLWORTHS 1234 SYDNEY NS AUS Card xx1234 Value Date: 29/01/2025', ['woolworths', 'sydney']],
    ['SQ *BEAN THERE CAFE Sydney', ['bean', 'there', 'cafe', 'sydney']],
    ['PAYPAL *NETFLIX.COM 4029357733', ['netflix']],
    ['Transfer to xx4821 CommBank app', ['transfer', 'to', 'commbank', 'app']],
  ])('%s → %j', (description, expected) => {
    expect(merchantTokens(description)).toEqual(expected);
  });

  it('keeps a processor prefix when it is the only token', () => {
    expect(merchantTokens('PAYPAL 123456')).toEqual(['paypal']);
  });
});

describe('merchantKey', () => {
  it('groups store/card variants of the same merchant', () => {
    expect(merchantKey('WOOLWORTHS 1234 SYDNEY NS AUS Card xx1234')).toBe(
      merchantKey('WOOLWORTHS 5678 SYDNEY NS AUS Card xx9999 Value Date: 02/02/2025'),
    );
  });

  it('falls back to the lowercased description when nothing meaningful remains', () => {
    expect(merchantKey('12345')).toBe('12345');
  });
});

describe('tokenSimilarity', () => {
  it('is 0 for empty inputs and 1 for identical lists', () => {
    expect(tokenSimilarity([], ['a'])).toBe(0);
    expect(tokenSimilarity(['a', 'b'], ['a', 'b'])).toBe(1);
  });

  it('weights a shared leading token', () => {
    const sameLead = tokenSimilarity(['coles', 'bondi'], ['coles', 'newtown']);
    const otherLead = tokenSimilarity(['bondi', 'coles'], ['newtown', 'coles']);
    expect(sameLead).toBeGreaterThan(otherLead);
  });
});

describe('findSimilarTransactions', () => {
  const target = makeTransaction({ id: 't', description: 'WOOLWORTHS 1234 SYDNEY NS AUS Card xx1234' });
  const older = makeTransaction({ id: 'a', day: '2025-01-01', description: 'WOOLWORTHS 9999 SYDNEY NS AUS', categoryId: 'groceries' });
  const newer = makeTransaction({ id: 'b', day: '2025-06-01', description: 'WOOLWORTHS 4321 SYDNEY', categoryId: 'groceries' });
  const otherSuburb = makeTransaction({ id: 'c', day: '2025-03-01', description: 'WOOLWORTHS 1 PARRAMATTA', categoryId: 'groceries' });
  const unrelated = makeTransaction({ id: 'd', description: 'SHELL COLES EXPRESS SYDNEY', categoryId: 'fuel' });
  const index = buildSimilarityIndex([target, older, newer, otherSuburb, unrelated]);

  it('excludes the target itself and unrelated merchants', () => {
    const ids = findSimilarTransactions(index, target).map(m => m.transaction.id);
    expect(ids).not.toContain('t');
    expect(ids).not.toContain('d');
    expect(ids).toEqual(expect.arrayContaining(['a', 'b', 'c']));
  });

  it('orders by score, then most recent first', () => {
    const ids = findSimilarTransactions(index, target).map(m => m.transaction.id);
    // a and b share both tokens (equal score) → newer first; c only shares the merchant.
    expect(ids).toEqual(['b', 'a', 'c']);
  });

  it('respects limit and minScore', () => {
    expect(findSimilarTransactions(index, target, { limit: 1 })).toHaveLength(1);
    expect(findSimilarTransactions(index, target, { minScore: 0.99 }).map(m => m.transaction.id)).toEqual(['b', 'a']);
  });

  it('returns nothing for a description with no meaningful tokens', () => {
    expect(findSimilarTransactions(index, { id: 'x', description: '123 456' })).toEqual([]);
  });
});

describe('suggestCategory', () => {
  const match = (categoryId: string | null, score = 1, day = '2025-01-01') => ({
    transaction: makeTransaction({ categoryId, day }),
    score,
  });

  it('returns null with no categorised history', () => {
    expect(suggestCategory([])).toBeNull();
    expect(suggestCategory([match(null)])).toBeNull();
  });

  it('picks the most used category and reports counts', () => {
    expect(suggestCategory([match('a'), match('a'), match('b'), match(null)])).toEqual({
      categoryId: 'a',
      count: 2,
      categorisedCount: 3,
    });
  });

  it('weights by similarity score', () => {
    expect(suggestCategory([match('a', 0.5), match('a', 0.5), match('b', 1.0001)])?.categoryId).toBe('b');
  });

  it('breaks ties by most recent use', () => {
    expect(suggestCategory([match('old', 1, '2024-01-01'), match('new', 1, '2025-01-01')])?.categoryId).toBe('new');
  });
});
