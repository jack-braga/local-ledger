import { Transaction } from '@/types/finance';

/**
 * "What was this?" — find past transactions whose description looks like the
 * same merchant, so a cryptic bank description can be identified from how you
 * categorised/annotated it before.
 *
 * Bank descriptions carry noise around the merchant name: store numbers, card
 * suffixes ("Card xx1234"), "Value Date: 01/02/2025", country/state codes and
 * payment-processor prefixes ("SQ *", "PAYPAL *"). `merchantTokens` strips that
 * noise; similarity is a token-set overlap with extra weight on the leading
 * token (usually the merchant).
 */

const NOISE_TOKENS = new Set([
  'card', 'value', 'date', 'visa', 'debit', 'credit', 'purchase', 'eftpos', 'pos', 'aus', 'au', 'australia',
  'nsw', 'ns', 'vic', 'qld', 'wa', 'sa', 'tas', 'act', 'nt', 'pty', 'ltd', 'the', 'and', 'of', 'xx', 'ref',
  'receipt', 'tap', 'contactless', 'online', 'payment', 'fee', 'aud', 'usd', 'int', 'intl', 'ap', 'www', 'com',
]);
/** Payment processors that prefix the real merchant name. */
const PROCESSOR_PREFIXES = new Set(['sq', 'sp', 'pp', 'paypal', 'zip', 'afterpay', 'ls', 'tst', 'sumup', 'stripe', 'ezi']);

/** Normalised merchant-ish tokens of a description, in order. */
export function merchantTokens(description: string): string[] {
  const raw = description
    .toLowerCase()
    .replace(/value date:?\s*\S+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean);
  const tokens = raw.filter(t => t.length >= 2 && !NOISE_TOKENS.has(t) && !/\d{2,}/.test(t) && !/^\d+$/.test(t));
  while (tokens.length > 1 && PROCESSOR_PREFIXES.has(tokens[0])) tokens.shift();
  return tokens;
}

/** A short, stable key for grouping by merchant (first two meaningful tokens). */
export function merchantKey(description: string): string {
  const tokens = merchantTokens(description);
  return tokens.slice(0, 2).join(' ') || description.trim().toLowerCase();
}

/** 0..1 similarity between two token lists. */
export function tokenSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let shared = 0;
  for (const t of setA) if (setB.has(t)) shared++;
  const jaccard = shared / (setA.size + setB.size - shared);
  // The leading token is usually the merchant — matching it matters most.
  const leadBonus = a[0] === b[0] ? 0.35 : 0;
  return Math.min(1, jaccard + leadBonus);
}

interface IndexedTransaction {
  transaction: Transaction;
  tokens: string[];
}

export interface SimilarityIndex {
  /** token → transactions containing it (only the first 3 tokens are indexed). */
  byToken: Map<string, IndexedTransaction[]>;
}

/** Build once per transaction list; lookups then only scan candidate buckets. */
export function buildSimilarityIndex(transactions: Transaction[]): SimilarityIndex {
  const byToken = new Map<string, IndexedTransaction[]>();
  for (const transaction of transactions) {
    const tokens = merchantTokens(transaction.description);
    const entry = { transaction, tokens };
    for (const token of new Set(tokens.slice(0, 3))) {
      const bucket = byToken.get(token);
      if (bucket) bucket.push(entry);
      else byToken.set(token, [entry]);
    }
  }
  return { byToken };
}

export interface SimilarMatch {
  transaction: Transaction;
  score: number;
}

export interface FindSimilarOptions {
  /** Minimum similarity, 0..1. */
  minScore?: number;
  limit?: number;
}

/**
 * Transactions similar to `target` (excluding itself), best match first, then
 * most recent first.
 */
export function findSimilarTransactions(
  index: SimilarityIndex,
  target: Pick<Transaction, 'id' | 'description'>,
  { minScore = 0.5, limit = 50 }: FindSimilarOptions = {},
): SimilarMatch[] {
  const tokens = merchantTokens(target.description);
  if (tokens.length === 0) return [];
  const seen = new Set<string>([target.id]);
  const matches: SimilarMatch[] = [];
  for (const token of tokens.slice(0, 3)) {
    for (const entry of index.byToken.get(token) ?? []) {
      if (seen.has(entry.transaction.id)) continue;
      seen.add(entry.transaction.id);
      const score = tokenSimilarity(tokens, entry.tokens);
      if (score >= minScore) matches.push({ transaction: entry.transaction, score });
    }
  }
  matches.sort((a, b) => b.score - a.score || (a.transaction.date < b.transaction.date ? 1 : -1));
  return matches.slice(0, limit);
}

export interface CategorySuggestion {
  categoryId: string;
  /** How many similar transactions used this category. */
  count: number;
  /** How many similar transactions were categorised at all. */
  categorisedCount: number;
}

/**
 * The category most often used for similar transactions (score-weighted), or
 * null when there's no categorised history. Ties go to the most recent use.
 */
export function suggestCategory(matches: SimilarMatch[]): CategorySuggestion | null {
  const tally = new Map<string, { weight: number; count: number; latest: string }>();
  let categorisedCount = 0;
  for (const { transaction, score } of matches) {
    if (!transaction.categoryId) continue;
    categorisedCount++;
    const entry = tally.get(transaction.categoryId) ?? { weight: 0, count: 0, latest: '' };
    entry.weight += score;
    entry.count++;
    if (transaction.date > entry.latest) entry.latest = transaction.date;
    tally.set(transaction.categoryId, entry);
  }
  let best: [string, { weight: number; count: number; latest: string }] | null = null;
  for (const item of tally) {
    if (!best || item[1].weight > best[1].weight || (item[1].weight === best[1].weight && item[1].latest > best[1].latest)) {
      best = item;
    }
  }
  return best ? { categoryId: best[0], count: best[1].count, categorisedCount } : null;
}
