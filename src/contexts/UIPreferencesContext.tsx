import { createContext, useContext, useState, useEffect, useMemo, type ReactNode } from 'react';
import { TransactionFilters, DEFAULT_FILTERS, pruneFilters } from '@/utils/transactionFilters';
import { useFinance } from '@/contexts/FinanceContext';

export const UI_PREFS_STORAGE_KEY = 'localledger-ui-prefs';
const STORAGE_KEY = UI_PREFS_STORAGE_KEY;

interface SerializedFilters {
  dateRange: {
    startDate: string | null;
    endDate: string | null;
  };
  transactionTypes: string[];
  accountIds: string[];
  categoryIds: string[];
}

/**
 * Budget-page review range (whole months) that the user explicitly chose.
 * null = no choice: the Budget page follows the shared date filter (or This month).
 */
export interface BudgetRangePref {
  preset: string;
  customStart: string;
  customEnd: string;
}

interface StoredPreferences {
  isCompressed: boolean;
  filters: SerializedFilters;
  categoriesActiveTab: string;
  /**
   * Stored under a new key: the old `budgetRange` was auto-saved on first visit
   * (not a real choice) and froze the range, so it is deliberately ignored.
   */
  budgetRangeChoice: BudgetRangePref | null;
}

export function serializeFilters(filters: TransactionFilters): SerializedFilters {
  return {
    ...filters,
    dateRange: {
      startDate: filters.dateRange.startDate?.toISOString() ?? null,
      endDate: filters.dateRange.endDate?.toISOString() ?? null,
    },
  };
}

function toDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function stringArray(value: unknown, fallback: string[]): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : fallback;
}

/** Tolerant of older/partial/corrupt stored shapes: anything missing falls back to the default. */
export function deserializeFilters(stored: Partial<SerializedFilters> | null | undefined): TransactionFilters {
  if (!stored || typeof stored !== 'object') return DEFAULT_FILTERS;
  const types = stringArray(stored.transactionTypes, DEFAULT_FILTERS.transactionTypes);
  return {
    dateRange: {
      startDate: toDate(stored.dateRange?.startDate),
      endDate: toDate(stored.dateRange?.endDate),
    },
    transactionTypes: types.length > 0 ? types : ['all'],
    accountIds: stringArray(stored.accountIds, []),
    categoryIds: stringArray(stored.categoryIds, []),
  };
}

interface LoadedPreferences {
  isCompressed: boolean;
  filters: TransactionFilters;
  categoriesActiveTab: string;
  budgetRange: BudgetRangePref | null;
}

function isBudgetRangePref(value: unknown): value is BudgetRangePref {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.preset === 'string' && typeof v.customStart === 'string' && typeof v.customEnd === 'string';
}

export function loadPreferences(): LoadedPreferences {
  const defaults: LoadedPreferences = {
    isCompressed: false,
    filters: DEFAULT_FILTERS,
    categoriesActiveTab: 'categories',
    budgetRange: null,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const stored: StoredPreferences = JSON.parse(raw);
    return {
      isCompressed: stored.isCompressed ?? false,
      filters: deserializeFilters(stored.filters),
      categoriesActiveTab: stored.categoriesActiveTab ?? 'categories',
      budgetRange: isBudgetRangePref(stored.budgetRangeChoice) ? stored.budgetRangeChoice : null,
    };
  } catch {
    return defaults;
  }
}

function savePreferences(
  isCompressed: boolean,
  filters: TransactionFilters,
  categoriesActiveTab: string,
  budgetRange: BudgetRangePref | null,
) {
  try {
    const data: StoredPreferences = {
      isCompressed,
      filters: serializeFilters(filters),
      categoriesActiveTab,
      budgetRangeChoice: budgetRange,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // localStorage unavailable — silently ignore
  }
}

interface UIPreferencesContextType {
  isCompressed: boolean;
  setIsCompressed: (value: boolean) => void;
  filters: TransactionFilters;
  setFilters: (filters: TransactionFilters) => void;
  categoriesActiveTab: string;
  setCategoriesActiveTab: (value: string) => void;
  budgetRange: BudgetRangePref | null;
  setBudgetRange: (value: BudgetRangePref | null) => void;
}

const UIPreferencesContext = createContext<UIPreferencesContextType | null>(null);

export function UIPreferencesProvider({ children }: { children: ReactNode }) {
  const { state, isLoading } = useFinance();
  const [initial] = useState(loadPreferences);
  const [isCompressed, setIsCompressedRaw] = useState(initial.isCompressed);
  const [storedFilters, setFiltersRaw] = useState(initial.filters);
  const [categoriesActiveTab, setCategoriesActiveTabRaw] = useState(initial.categoriesActiveTab);
  const [budgetRange, setBudgetRangeRaw] = useState(initial.budgetRange);

  // Hide ids of deleted accounts/categories so a stale filter can't silently
  // empty every page. (Not pruned while loading, when the lists are still empty.)
  const filters = useMemo(
    () => (isLoading ? storedFilters : pruneFilters(storedFilters, state.accounts, state.categories)),
    [isLoading, storedFilters, state.accounts, state.categories],
  );

  // Persist on change
  useEffect(() => {
    savePreferences(isCompressed, filters, categoriesActiveTab, budgetRange);
  }, [isCompressed, filters, categoriesActiveTab, budgetRange]);

  // React state setters are already stable, so they're exposed directly.
  const value = useMemo<UIPreferencesContextType>(
    () => ({
      isCompressed,
      setIsCompressed: setIsCompressedRaw,
      filters,
      setFilters: setFiltersRaw,
      categoriesActiveTab,
      setCategoriesActiveTab: setCategoriesActiveTabRaw,
      budgetRange,
      setBudgetRange: setBudgetRangeRaw,
    }),
    [isCompressed, filters, categoriesActiveTab, budgetRange],
  );

  return (
    <UIPreferencesContext.Provider value={value}>
      {children}
    </UIPreferencesContext.Provider>
  );
}

export function useUIPreferences() {
  const context = useContext(UIPreferencesContext);
  if (!context) {
    throw new Error('useUIPreferences must be used within a UIPreferencesProvider');
  }
  return context;
}
