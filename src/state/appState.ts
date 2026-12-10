import { Account, AppState, Bank, Category, CategoryBudget, CategoryRule, RuleTargetType, Transaction } from '@/types/finance';
import { toCanonicalIso } from '@/lib/dates';
import { createId, isHexColor } from '@/lib/ids';
import { DEFAULT_CURRENCY, STATE_VERSION } from './financeReducer';

/**
 * Validation + repair for persisted/imported `AppState`.
 *
 * Everything that enters the app from outside (IndexedDB, legacy localStorage,
 * a user's JSON backup) goes through `parseAppState`, so the rest of the code can
 * trust the shape. It is deliberately forgiving about *items* (bad rows are
 * dropped or repaired and reported as warnings) but strict about the *root*:
 * a file that isn't a Local Ledger backup at all is rejected with an error,
 * instead of being saved and crashing every page.
 */

export class InvalidStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidStateError';
  }
}

export interface ParsedAppState {
  state: AppState;
  /** Human-readable notes about repairs made (dropped rows, fixed references…). */
  warnings: string[];
}

const BANKS: readonly Bank[] = ['CBA', 'CBA_CC', 'STGEORGE', 'OTHER'];
const TARGET_TYPES: readonly RuleTargetType[] = ['INCOME', 'EXPENSE', 'ALL'];
const FALLBACK_COLOR = '#64748b';
const RECOVERED_ACCOUNT_COLOR = '#94a3b8';

type Obj = Record<string, unknown>;

function isObject(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function arrayField(root: Obj, key: string, warnings: string[]): unknown[] {
  const value = root[key];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    warnings.push(`"${key}" was not a list and was ignored.`);
    return [];
  }
  return value;
}

/** Keep the first occurrence of each id; give later duplicates a fresh id. */
function uniqueId(id: string | null, seen: Set<string>, prefix: string): string {
  let next = id && id.trim() ? id : createId(prefix);
  if (seen.has(next)) next = createId(prefix);
  seen.add(next);
  return next;
}

function parseAccounts(raw: unknown[], warnings: string[]): Account[] {
  const seen = new Set<string>();
  const out: Account[] = [];
  let dropped = 0;
  for (const item of raw) {
    if (!isObject(item) || !str(item.name)?.trim()) {
      dropped++;
      continue;
    }
    const bankId = BANKS.includes(item.bankId as Bank) ? (item.bankId as Bank) : undefined;
    const color = str(item.color);
    out.push({
      id: uniqueId(str(item.id), seen, 'acc'),
      name: str(item.name)!.trim(),
      color: color && isHexColor(color) ? color : FALLBACK_COLOR,
      ...(str(item.institution) ? { institution: str(item.institution)! } : {}),
      ...(bankId ? { bankId } : {}),
    });
  }
  if (dropped) warnings.push(`Dropped ${dropped} invalid account(s).`);
  return out;
}

function parseCategories(raw: unknown[], warnings: string[]): Category[] {
  const seen = new Set<string>();
  const out: Category[] = [];
  let dropped = 0;
  for (const item of raw) {
    if (!isObject(item) || !str(item.name)?.trim()) {
      dropped++;
      continue;
    }
    out.push({
      id: uniqueId(str(item.id), seen, 'cat'),
      name: str(item.name)!.trim(),
      ...(str(item.color) ? { color: str(item.color)! } : {}),
      ...(str(item.icon) ? { icon: str(item.icon)! } : {}),
    });
  }
  if (dropped) warnings.push(`Dropped ${dropped} invalid categor${dropped === 1 ? 'y' : 'ies'}.`);
  return out;
}

function parseTransactions(raw: unknown[], currency: string, warnings: string[]): Transaction[] {
  const seen = new Set<string>();
  const out: Transaction[] = [];
  let dropped = 0;
  for (const item of raw) {
    if (!isObject(item)) {
      dropped++;
      continue;
    }
    const date = toCanonicalIso(item.date);
    const amount = toNumber(item.amount);
    const accountId = str(item.accountId);
    if (!date || amount === null || !accountId) {
      dropped++;
      continue;
    }
    const originalData = isObject(item.originalData)
      ? Object.fromEntries(Object.entries(item.originalData).map(([k, v]) => [k, String(v ?? '')]))
      : undefined;
    out.push({
      id: uniqueId(str(item.id), seen, 'txn'),
      date,
      description: str(item.description) ?? '',
      amount,
      currency: str(item.currency) || currency,
      categoryId: str(item.categoryId) || null,
      accountId,
      isManualEntry: item.isManualEntry === true,
      ...(str(item.notes) ? { notes: str(item.notes)! } : {}),
      ...(originalData ? { originalData } : {}),
    });
  }
  if (dropped) warnings.push(`Dropped ${dropped} transaction(s) missing a valid date, amount or account.`);
  return out;
}

function parseRules(raw: unknown[], categoryIds: Set<string>, warnings: string[]): CategoryRule[] {
  const seen = new Set<string>();
  const out: CategoryRule[] = [];
  let dropped = 0;
  for (const item of raw) {
    if (
      !isObject(item) ||
      !str(item.pattern) ||
      (item.matchType !== 'contains' && item.matchType !== 'regex') ||
      !categoryIds.has(str(item.categoryId) ?? '')
    ) {
      dropped++;
      continue;
    }
    out.push({
      id: uniqueId(str(item.id), seen, 'rule'),
      matchType: item.matchType,
      pattern: str(item.pattern)!,
      categoryId: str(item.categoryId)!,
      targetType: TARGET_TYPES.includes(item.targetType as RuleTargetType)
        ? (item.targetType as RuleTargetType)
        : 'ALL',
      ...(item.caseSensitive === true ? { caseSensitive: true } : {}),
    });
  }
  if (dropped) warnings.push(`Dropped ${dropped} invalid rule(s).`);
  return out;
}

function parseBudgets(raw: unknown[], categoryIds: Set<string>, warnings: string[]): CategoryBudget[] {
  const byCategory = new Map<string, CategoryBudget>();
  let dropped = 0;
  for (const item of raw) {
    const categoryId = isObject(item) ? str(item.categoryId) : null;
    const amount = isObject(item) ? toNumber(item.monthlyAmount) : null;
    if (!categoryId || !categoryIds.has(categoryId) || amount === null || amount <= 0) {
      dropped++;
      continue;
    }
    byCategory.set(categoryId, { categoryId, monthlyAmount: amount });
  }
  if (dropped) warnings.push(`Dropped ${dropped} invalid budget(s).`);
  return [...byCategory.values()];
}

/**
 * Validate and repair an unknown value into an `AppState`.
 * @throws InvalidStateError when the value isn't recognisably app data.
 */
export function parseAppState(raw: unknown, now: Date = new Date()): ParsedAppState {
  if (!isObject(raw)) {
    throw new InvalidStateError('This file does not contain Local Ledger data (expected a JSON object).');
  }
  const known = ['transactions', 'accounts', 'categories', 'rules', 'budgets'];
  if (!known.some(key => key in raw)) {
    throw new InvalidStateError(
      'This file does not look like a Local Ledger backup (no transactions, accounts or categories found).',
    );
  }

  const warnings: string[] = [];
  const currency = str(raw.currency) || DEFAULT_CURRENCY;
  const accounts = parseAccounts(arrayField(raw, 'accounts', warnings), warnings);
  const categories = parseCategories(arrayField(raw, 'categories', warnings), warnings);
  let transactions = parseTransactions(arrayField(raw, 'transactions', warnings), currency, warnings);

  // Repair dangling category references (older versions didn't clear them on delete).
  const categoryIds = new Set(categories.map(c => c.id));
  let clearedCategories = 0;
  transactions = transactions.map(t => {
    if (t.categoryId && !categoryIds.has(t.categoryId)) {
      clearedCategories++;
      return { ...t, categoryId: null };
    }
    return t;
  });
  if (clearedCategories) {
    warnings.push(`${clearedCategories} transaction(s) referenced a deleted category and are now uncategorised.`);
  }

  // Older versions deleted accounts but kept their transactions. Give such
  // orphans a placeholder account so they stay visible, filterable and deletable.
  const accountIds = new Set(accounts.map(a => a.id));
  const orphanAccountIds = [...new Set(transactions.map(t => t.accountId).filter(id => !accountIds.has(id)))];
  orphanAccountIds.forEach((id, i) => {
    accounts.push({
      id,
      name: orphanAccountIds.length > 1 ? `Recovered account ${i + 1}` : 'Recovered account',
      color: RECOVERED_ACCOUNT_COLOR,
    });
  });
  if (orphanAccountIds.length) {
    warnings.push(`Created ${orphanAccountIds.length} placeholder account(s) for transactions whose account was deleted.`);
  }

  return {
    state: {
      transactions,
      accounts,
      categories,
      rules: parseRules(arrayField(raw, 'rules', warnings), categoryIds, warnings),
      budgets: parseBudgets(arrayField(raw, 'budgets', warnings), categoryIds, warnings),
      currency,
      version: str(raw.version) || STATE_VERSION,
      lastModified: toCanonicalIso(raw.lastModified) ?? now.toISOString(),
    },
    warnings,
  };
}

/** Parse the text of a JSON backup file. @throws InvalidStateError */
export function parseAppStateJson(text: string): ParsedAppState {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new InvalidStateError('This file is not valid JSON.');
  }
  return parseAppState(raw);
}
