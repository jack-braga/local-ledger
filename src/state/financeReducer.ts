import { AppState, Account, Category, CategoryBudget, CategoryRule, Transaction } from '@/types/finance';

/**
 * The whole app's data is one `AppState` object, changed only through these
 * actions. The reducer is pure (apart from stamping `lastModified`) and is
 * unit-tested in `financeReducer.test.ts` — add a test with every new action.
 *
 * Invariants the reducer maintains:
 * - Deleting a category un-categorises its transactions and removes its rules
 *   and budget (no dangling `categoryId`s).
 * - Deleting an account deletes its transactions (they would otherwise be
 *   orphaned: invisible to account filters but still counted in totals).
 * - Actions that change nothing return the *same* state object, so no re-render
 *   or IndexedDB save is triggered.
 */
export type FinanceAction =
  | { type: 'ADD_TRANSACTIONS'; transactions: Transaction[] }
  | { type: 'UPDATE_TRANSACTION'; id: string; updates: Partial<Transaction> }
  /** Apply the same partial update to many transactions (bulk edit). */
  | { type: 'UPDATE_TRANSACTIONS'; ids: string[]; updates: Partial<Transaction> }
  /** Set a (possibly different) category per transaction, e.g. from rules. */
  | { type: 'SET_TRANSACTION_CATEGORIES'; assignments: { id: string; categoryId: string | null }[] }
  | { type: 'DELETE_TRANSACTION'; id: string }
  | { type: 'DELETE_TRANSACTIONS'; ids: string[] }
  | { type: 'MERGE_TRANSACTION'; id: string; csvData: { date: string; description: string } }
  | { type: 'ADD_ACCOUNT'; account: Account }
  | { type: 'UPDATE_ACCOUNT'; id: string; updates: Partial<Account> }
  | { type: 'DELETE_ACCOUNT'; id: string }
  | { type: 'ADD_CATEGORY'; category: Category }
  | { type: 'UPDATE_CATEGORY'; id: string; updates: Partial<Category> }
  | { type: 'DELETE_CATEGORY'; id: string }
  | { type: 'ADD_RULE'; rule: CategoryRule }
  | { type: 'UPDATE_RULE'; id: string; updates: Partial<CategoryRule> }
  | { type: 'DELETE_RULE'; id: string }
  | { type: 'REORDER_RULES'; ruleIds: string[] }
  | { type: 'UPDATE_CURRENCY'; currency: string }
  | { type: 'SET_BUDGET'; budget: CategoryBudget }
  | { type: 'DELETE_BUDGET'; categoryId: string }
  /** Replace everything. The payload must already be validated (see `parseAppState`). */
  | { type: 'IMPORT_STATE'; state: AppState }
  | { type: 'RESET_STATE' };

export const DEFAULT_CURRENCY = 'AUD';
export const STATE_VERSION = '1.0.0';

export function createInitialState(now: Date = new Date()): AppState {
  return {
    transactions: [],
    accounts: [],
    categories: [],
    rules: [],
    budgets: [],
    currency: DEFAULT_CURRENCY,
    version: STATE_VERSION,
    lastModified: now.toISOString(),
  };
}

function updateWhere<T extends { id: string }>(items: T[], ids: Set<string>, update: (item: T) => T): T[] {
  let changed = false;
  const next = items.map(item => {
    if (!ids.has(item.id)) return item;
    changed = true;
    return update(item);
  });
  return changed ? next : items;
}

function removeWhere<T>(items: T[], predicate: (item: T) => boolean): T[] {
  const next = items.filter(item => !predicate(item));
  return next.length === items.length ? items : next;
}

function applyAction(state: AppState, action: FinanceAction): AppState {
  switch (action.type) {
    case 'ADD_TRANSACTIONS':
      if (action.transactions.length === 0) return state;
      return { ...state, transactions: [...state.transactions, ...action.transactions] };

    case 'UPDATE_TRANSACTION':
      return applyAction(state, { type: 'UPDATE_TRANSACTIONS', ids: [action.id], updates: action.updates });

    case 'UPDATE_TRANSACTIONS': {
      const { id: _ignoredId, ...updates } = action.updates;
      const transactions = updateWhere(state.transactions, new Set(action.ids), t => ({ ...t, ...updates }));
      return transactions === state.transactions ? state : { ...state, transactions };
    }

    case 'SET_TRANSACTION_CATEGORIES': {
      if (action.assignments.length === 0) return state;
      const byId = new Map(action.assignments.map(a => [a.id, a.categoryId]));
      const transactions = updateWhere(state.transactions, new Set(byId.keys()), t => ({
        ...t,
        categoryId: byId.get(t.id) ?? null,
      }));
      return transactions === state.transactions ? state : { ...state, transactions };
    }

    case 'MERGE_TRANSACTION': {
      // CSV is the source of truth for date/description; user data (category, notes) is preserved.
      const transactions = updateWhere(state.transactions, new Set([action.id]), t => ({
        ...t,
        date: action.csvData.date,
        description: action.csvData.description,
      }));
      return transactions === state.transactions ? state : { ...state, transactions };
    }

    case 'DELETE_TRANSACTION':
      return applyAction(state, { type: 'DELETE_TRANSACTIONS', ids: [action.id] });

    case 'DELETE_TRANSACTIONS': {
      const ids = new Set(action.ids);
      const transactions = removeWhere(state.transactions, t => ids.has(t.id));
      return transactions === state.transactions ? state : { ...state, transactions };
    }

    case 'ADD_ACCOUNT':
      return { ...state, accounts: [...state.accounts, action.account] };

    case 'UPDATE_ACCOUNT': {
      const { id: _ignoredId, ...updates } = action.updates;
      const accounts = updateWhere(state.accounts, new Set([action.id]), a => ({ ...a, ...updates }));
      return accounts === state.accounts ? state : { ...state, accounts };
    }

    case 'DELETE_ACCOUNT': {
      const accounts = removeWhere(state.accounts, a => a.id === action.id);
      if (accounts === state.accounts) return state;
      return {
        ...state,
        accounts,
        transactions: removeWhere(state.transactions, t => t.accountId === action.id),
      };
    }

    case 'ADD_CATEGORY':
      return { ...state, categories: [...state.categories, action.category] };

    case 'UPDATE_CATEGORY': {
      const { id: _ignoredId, ...updates } = action.updates;
      const categories = updateWhere(state.categories, new Set([action.id]), c => ({ ...c, ...updates }));
      return categories === state.categories ? state : { ...state, categories };
    }

    case 'DELETE_CATEGORY': {
      const categories = removeWhere(state.categories, c => c.id === action.id);
      if (categories === state.categories) return state;
      const affected = new Set(state.transactions.filter(t => t.categoryId === action.id).map(t => t.id));
      return {
        ...state,
        categories,
        rules: removeWhere(state.rules, r => r.categoryId === action.id),
        budgets: removeWhere(state.budgets, b => b.categoryId === action.id),
        transactions: updateWhere(state.transactions, affected, t => ({ ...t, categoryId: null })),
      };
    }

    case 'ADD_RULE':
      return { ...state, rules: [...state.rules, action.rule] };

    case 'UPDATE_RULE': {
      const { id: _ignoredId, ...updates } = action.updates;
      const rules = updateWhere(state.rules, new Set([action.id]), r => ({ ...r, ...updates }));
      return rules === state.rules ? state : { ...state, rules };
    }

    case 'DELETE_RULE': {
      const rules = removeWhere(state.rules, r => r.id === action.id);
      return rules === state.rules ? state : { ...state, rules };
    }

    case 'REORDER_RULES': {
      const ruleMap = new Map(state.rules.map(r => [r.id, r]));
      const listed = new Set(action.ruleIds);
      const reordered = action.ruleIds
        .map(id => ruleMap.get(id))
        .filter((rule): rule is CategoryRule => rule !== undefined);
      // Rules missing from the list keep their relative order at the end.
      const remaining = state.rules.filter(r => !listed.has(r.id));
      const rules = [...reordered, ...remaining];
      const unchanged = rules.length === state.rules.length && rules.every((r, i) => r === state.rules[i]);
      return unchanged ? state : { ...state, rules };
    }

    case 'UPDATE_CURRENCY':
      return action.currency === state.currency ? state : { ...state, currency: action.currency };

    case 'SET_BUDGET': {
      const exists = state.budgets.some(b => b.categoryId === action.budget.categoryId);
      return {
        ...state,
        budgets: exists
          ? state.budgets.map(b => (b.categoryId === action.budget.categoryId ? action.budget : b))
          : [...state.budgets, action.budget],
      };
    }

    case 'DELETE_BUDGET': {
      const budgets = removeWhere(state.budgets, b => b.categoryId === action.categoryId);
      return budgets === state.budgets ? state : { ...state, budgets };
    }

    case 'IMPORT_STATE':
      return { ...action.state };

    case 'RESET_STATE':
      return createInitialState();

    default:
      return state;
  }
}

export function financeReducer(state: AppState, action: FinanceAction): AppState {
  const next = applyAction(state, action);
  if (next === state) return state;
  return { ...next, lastModified: new Date().toISOString() };
}
