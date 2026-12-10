import { CategoryRule, Transaction, TransactionType } from '@/types/finance';

/**
 * Rule matching — the single implementation used by import auto-categorisation,
 * the "apply rule" actions and the rule editor's live test box.
 *
 * Rules are evaluated in array order; the first matching rule wins.
 */

/** Derives transaction type from amount: positive (or zero) = INCOME, negative = EXPENSE. */
export function getTransactionType(amount: number): TransactionType {
  return amount >= 0 ? 'INCOME' : 'EXPENSE';
}

type RuleTest = (description: string) => boolean;

/** True when `pattern` compiles as a JavaScript regular expression. */
export function isValidRegex(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

/**
 * Compile one rule's pattern into a predicate. Invalid regexes compile to a
 * predicate that never matches (they're rejected in the editor, but old data or
 * a JSON import could still contain one).
 */
export function compilePattern(
  pattern: string,
  matchType: CategoryRule['matchType'],
  caseSensitive = false,
): RuleTest {
  if (!pattern) return () => false;
  if (matchType === 'regex') {
    let regex: RegExp;
    try {
      regex = new RegExp(pattern, caseSensitive ? '' : 'i');
    } catch {
      return () => false;
    }
    return description => regex.test(description);
  }
  if (caseSensitive) return description => description.includes(pattern);
  const needle = pattern.toLowerCase();
  return description => description.toLowerCase().includes(needle);
}

function appliesToType(rule: CategoryRule, type: TransactionType): boolean {
  return rule.targetType === 'ALL' || rule.targetType === type;
}

/** Does a single rule match a description/amount? (Uncompiled convenience for one-off checks.) */
export function ruleMatches(rule: CategoryRule, description: string, amount: number): boolean {
  if (!appliesToType(rule, getTransactionType(amount))) return false;
  return compilePattern(rule.pattern, rule.matchType, rule.caseSensitive)(description);
}

export type CategoryMatcher = (description: string, amount: number) => string | null;

/**
 * Compile an ordered rule list once and return a fast matcher. Use this when
 * categorising many transactions — it avoids re-creating a RegExp per
 * transaction per rule.
 */
export function createMatcher(rules: CategoryRule[]): CategoryMatcher {
  const compiled = rules.map(rule => ({
    rule,
    test: compilePattern(rule.pattern, rule.matchType, rule.caseSensitive),
  }));
  return (description, amount) => {
    const type = getTransactionType(amount);
    for (const { rule, test } of compiled) {
      if (appliesToType(rule, type) && test(description)) return rule.categoryId;
    }
    return null;
  };
}

/** First matching rule's category for a description, or null. */
export function matchCategory(
  description: string,
  rules: CategoryRule[],
  type: TransactionType,
): string | null {
  // A representative amount for the type keeps one code path for type filtering.
  return createMatcher(rules)(description, type === 'EXPENSE' ? -1 : 1);
}

export function autoCategorizeTransaction(
  transaction: Pick<Transaction, 'description' | 'amount'>,
  rules: CategoryRule[],
): string | null {
  return createMatcher(rules)(transaction.description, transaction.amount);
}

export interface CategoryAssignment {
  id: string;
  categoryId: string;
}

/**
 * Category assignments for every *uncategorised* transaction that the given
 * rules match. Already-categorised transactions are never touched, so manual
 * choices are preserved.
 */
export function categorizeUncategorized(
  transactions: Transaction[],
  rules: CategoryRule[],
): CategoryAssignment[] {
  if (rules.length === 0) return [];
  const match = createMatcher(rules);
  const out: CategoryAssignment[] = [];
  for (const t of transactions) {
    if (t.categoryId) continue;
    const categoryId = match(t.description, t.amount);
    if (categoryId) out.push({ id: t.id, categoryId });
  }
  return out;
}
