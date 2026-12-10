import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, ReactNode } from 'react';
import { AppState } from '@/types/finance';
import { loadState, requestPersistentStorage, saveState } from '@/lib/db';
import { setDisplayCurrency } from '@/lib/format';
import { todayInputValue } from '@/lib/dates';
import { toast } from '@/hooks/use-toast';
import { createInitialState, financeReducer, FinanceAction } from '@/state/financeReducer';
import { parseAppStateJson } from '@/state/appState';

export type { FinanceAction } from '@/state/financeReducer';

/** Debounce for persisting to IndexedDB after a change. Pending saves are flushed when the tab is hidden/closed. */
const SAVE_DEBOUNCE_MS = 500;

interface FinanceContextValue {
  state: AppState;
  dispatch: React.Dispatch<FinanceAction>;
  exportState: () => void;
  /** Replace all data with a JSON backup. Resolves with repair warnings; rejects with `InvalidStateError`. */
  importState: (file: File) => Promise<string[]>;
  isLoading: boolean;
}

const FinanceContext = createContext<FinanceContextValue | undefined>(undefined);

export function FinanceProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(financeReducer, undefined, () => createInitialState());
  const [isLoading, setIsLoading] = useState(true);

  // Keep formatting in sync with Settings → Currency before children render.
  setDisplayCurrency(state.currency);

  const latestState = useRef(state);
  latestState.current = state;
  const lastSaved = useRef<AppState | null>(null);
  const saveErrorShown = useRef(false);

  const flush = useCallback(async () => {
    const current = latestState.current;
    if (current === lastSaved.current) return;
    const ok = await saveState(current);
    if (ok) {
      lastSaved.current = current;
      saveErrorShown.current = false;
    } else if (!saveErrorShown.current) {
      saveErrorShown.current = true;
      toast({
        title: 'Could not save your changes',
        description: 'Browser storage is unavailable or full. Export a JSON backup from Settings to avoid losing data.',
        variant: 'destructive',
      });
    }
  }, []);

  // Load from IndexedDB on mount (with localStorage migration).
  useEffect(() => {
    let cancelled = false;
    loadState()
      .then(({ state: stored, warnings }) => {
        if (cancelled) return;
        if (stored) dispatch({ type: 'IMPORT_STATE', state: stored });
        if (warnings.length) {
          toast({ title: 'Your data was repaired on load', description: warnings.join(' ') });
        }
      })
      .catch(error => console.error('Failed to load state:', error))
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    void requestPersistentStorage();
    return () => {
      cancelled = true;
    };
  }, []);

  // Save on change (debounced) once loading has finished.
  useEffect(() => {
    if (isLoading) return;
    const timeoutId = setTimeout(() => void flush(), SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timeoutId);
  }, [state, isLoading, flush]);

  // Don't lose the last half-second of edits when the tab is closed or backgrounded.
  useEffect(() => {
    if (isLoading) return;
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    const onPageHide = () => void flush();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [isLoading, flush]);

  const exportState = useCallback(() => {
    const dataStr = JSON.stringify(latestState.current, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `local-ledger-backup-${todayInputValue()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, []);

  const importState = useCallback(async (file: File) => {
    const { state: imported, warnings } = parseAppStateJson(await file.text());
    dispatch({ type: 'IMPORT_STATE', state: imported });
    // Save immediately rather than waiting for the debounce.
    await saveState(imported);
    return warnings;
  }, []);

  const value = useMemo(
    () => ({ state, dispatch, exportState, importState, isLoading }),
    [state, exportState, importState, isLoading],
  );

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance() {
  const context = useContext(FinanceContext);
  if (!context) {
    throw new Error('useFinance must be used within a FinanceProvider');
  }
  return context;
}
