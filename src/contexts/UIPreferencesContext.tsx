import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import { TransactionFilters } from '@/components/TransactionFilters';

const STORAGE_KEY = 'localledger-ui-prefs';

interface SerializedFilters {
  dateRange: {
    startDate: string | null;
    endDate: string | null;
  };
  transactionTypes: string[];
  accountIds: string[];
  categoryIds: string[];
}

/** Persisted Budget-page review range (whole months). */
export interface BudgetRangePref {
  preset: string;
  customStart: string;
  customEnd: string;
}

interface StoredPreferences {
  isCompressed: boolean;
  filters: SerializedFilters;
  categoriesActiveTab: string;
  budgetRange: BudgetRangePref | null;
}

const DEFAULT_FILTERS: TransactionFilters = {
  dateRange: { startDate: null, endDate: null },
  transactionTypes: ['all'],
  accountIds: [],
  categoryIds: [],
};

function serializeFilters(filters: TransactionFilters): SerializedFilters {
  return {
    ...filters,
    dateRange: {
      startDate: filters.dateRange.startDate?.toISOString() ?? null,
      endDate: filters.dateRange.endDate?.toISOString() ?? null,
    },
  };
}

function deserializeFilters(stored: SerializedFilters): TransactionFilters {
  return {
    ...stored,
    dateRange: {
      startDate: stored.dateRange.startDate ? new Date(stored.dateRange.startDate) : null,
      endDate: stored.dateRange.endDate ? new Date(stored.dateRange.endDate) : null,
    },
  };
}

interface LoadedPreferences {
  isCompressed: boolean;
  filters: TransactionFilters;
  categoriesActiveTab: string;
  budgetRange: BudgetRangePref | null;
}

function loadPreferences(): LoadedPreferences {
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
      filters: stored.filters ? deserializeFilters(stored.filters) : DEFAULT_FILTERS,
      categoriesActiveTab: stored.categoriesActiveTab ?? 'categories',
      budgetRange: stored.budgetRange ?? null,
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
      budgetRange,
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
  setBudgetRange: (value: BudgetRangePref) => void;
}

const UIPreferencesContext = createContext<UIPreferencesContextType | null>(null);

export function UIPreferencesProvider({ children }: { children: ReactNode }) {
  const initial = loadPreferences();
  const [isCompressed, setIsCompressedRaw] = useState(initial.isCompressed);
  const [filters, setFiltersRaw] = useState(initial.filters);
  const [categoriesActiveTab, setCategoriesActiveTabRaw] = useState(initial.categoriesActiveTab);
  const [budgetRange, setBudgetRangeRaw] = useState(initial.budgetRange);

  // Persist on change
  useEffect(() => {
    savePreferences(isCompressed, filters, categoriesActiveTab, budgetRange);
  }, [isCompressed, filters, categoriesActiveTab, budgetRange]);

  const setIsCompressed = useCallback((value: boolean) => {
    setIsCompressedRaw(value);
  }, []);

  const setFilters = useCallback((newFilters: TransactionFilters) => {
    setFiltersRaw(newFilters);
  }, []);

  const setCategoriesActiveTab = useCallback((value: string) => {
    setCategoriesActiveTabRaw(value);
  }, []);

  const setBudgetRange = useCallback((value: BudgetRangePref) => {
    setBudgetRangeRaw(value);
  }, []);

  return (
    <UIPreferencesContext.Provider value={{ isCompressed, setIsCompressed, filters, setFilters, categoriesActiveTab, setCategoriesActiveTab, budgetRange, setBudgetRange }}>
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
