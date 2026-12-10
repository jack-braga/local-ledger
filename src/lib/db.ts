import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { AppState } from '@/types/finance';
import { parseAppState } from '@/state/appState';

/**
 * IndexedDB persistence. The whole `AppState` is stored as a single record.
 *
 * Loading always goes through `parseAppState`, so corrupt or legacy data is
 * repaired (or ignored) instead of crashing the app. localStorage is only a
 * migration source (pre-IndexedDB versions) and a last-resort fallback.
 */

interface LocalLedgerDB extends DBSchema {
  appState: {
    key: string;
    value: AppState;
  };
}

const DB_NAME = 'localledger';
const DB_VERSION = 1;
const STORE_NAME = 'appState' as const;
const STATE_KEY = 'financeAppState';
/** Legacy (pre-IndexedDB) and fallback localStorage key. */
export const LEGACY_STORAGE_KEY = 'financeAppState';

let dbPromise: Promise<IDBPDatabase<LocalLedgerDB>> | null = null;

function getDB() {
  // Reuse one connection instead of opening a new one on every save.
  dbPromise ??= openDB<LocalLedgerDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    },
  }).catch(error => {
    dbPromise = null; // allow a retry on the next call
    throw error;
  });
  return dbPromise;
}

/** Test hook: forget the cached connection (e.g. between fake-indexeddb resets). */
export function resetDbConnectionForTests(): void {
  dbPromise = null;
}

function readLegacy(): AppState | null {
  const stored = localStorage.getItem(LEGACY_STORAGE_KEY);
  if (!stored) return null;
  try {
    return parseAppState(JSON.parse(stored)).state;
  } catch (error) {
    console.error('Ignoring unreadable legacy localStorage data:', error);
    return null;
  }
}

export interface LoadResult {
  state: AppState | null;
  warnings: string[];
}

export async function loadState(): Promise<LoadResult> {
  try {
    const db = await getDB();
    const stored = await db.get(STORE_NAME, STATE_KEY);
    if (stored) {
      try {
        return parseAppState(stored);
      } catch (error) {
        // Keep the unreadable record under a separate key before the app's next
        // save overwrites it, so it can still be recovered by hand.
        const backupKey = `${STATE_KEY}-unreadable-${Date.now()}`;
        await db.put(STORE_NAME, stored, backupKey);
        console.error(`Stored data is unreadable; kept a copy under "${backupKey}" and starting empty:`, error);
        return {
          state: null,
          warnings: [
            'Saved data could not be read, so the app started empty. A copy was kept in browser storage; restore from a JSON backup if you have one.',
          ],
        };
      }
    }

    // Migration path: data saved by the localStorage-based version.
    const legacy = readLegacy();
    if (legacy) {
      await db.put(STORE_NAME, legacy, STATE_KEY);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      return { state: legacy, warnings: [] };
    }
    return { state: null, warnings: [] };
  } catch (error) {
    console.error('Failed to load from IndexedDB, falling back to localStorage:', error);
    return { state: readLegacy(), warnings: [] };
  }
}

/** Persist state. Resolves `false` (never throws) if neither IndexedDB nor localStorage worked. */
export async function saveState(state: AppState): Promise<boolean> {
  try {
    const db = await getDB();
    await db.put(STORE_NAME, state, STATE_KEY);
    return true;
  } catch (error) {
    console.error('Failed to save to IndexedDB, falling back to localStorage:', error);
    try {
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (fallbackError) {
      console.error('Failed to save to localStorage:', fallbackError);
      return false;
    }
  }
}

export async function clearState(): Promise<void> {
  try {
    const db = await getDB();
    await db.delete(STORE_NAME, STATE_KEY);
  } catch (error) {
    console.error('Failed to clear IndexedDB:', error);
  }
  localStorage.removeItem(LEGACY_STORAGE_KEY);
}

/**
 * Ask the browser not to evict our storage under pressure. Without this,
 * Safari and Chrome may silently clear IndexedDB for sites that aren't
 * installed — catastrophic for a local-only finance app. Best effort.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
