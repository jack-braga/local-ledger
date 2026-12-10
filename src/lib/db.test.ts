import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import { makeAccount, makeCategory, makeState, makeTransaction } from '@/test/factories';
import { clearState, LEGACY_STORAGE_KEY, loadState, resetDbConnectionForTests, saveState } from './db';

/** Minimal in-memory localStorage (node has none). */
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: key => store.get(key) ?? null,
    key: index => [...store.keys()][index] ?? null,
    removeItem: key => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, String(value));
    },
  };
}

function sampleState() {
  return makeState({
    accounts: [makeAccount({ id: 'acc-1', name: 'Everyday' })],
    categories: [makeCategory({ id: 'cat-1', name: 'Groceries' })],
    transactions: [makeTransaction({ id: 't1', accountId: 'acc-1', categoryId: 'cat-1', day: '2025-01-31', amount: -5.26 })],
    budgets: [{ categoryId: 'cat-1', monthlyAmount: 600 }],
    lastModified: '2026-01-05T00:00:00.000Z',
  });
}

/** Write a raw record straight into the store, bypassing saveState. */
async function writeRaw(value: unknown) {
  const db = await openDB('localledger', 1, {
    upgrade(d) {
      if (!d.objectStoreNames.contains('appState')) d.createObjectStore('appState');
    },
  });
  await db.put('appState', value, 'financeAppState');
  db.close();
}

let storage: Storage;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  resetDbConnectionForTests();
  storage = createMemoryStorage();
  vi.stubGlobal('localStorage', storage);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('db', () => {
  it('load with nothing stored → state null, no warnings', async () => {
    expect(await loadState()).toEqual({ state: null, warnings: [] });
  });

  it('save → load round-trips the state', async () => {
    const state = sampleState();
    expect(await saveState(state)).toBe(true);
    expect(await loadState()).toEqual({ state, warnings: [] });
  });

  it('later saves overwrite earlier ones', async () => {
    await saveState(sampleState());
    const next = makeState({ currency: 'EUR', accounts: [], lastModified: '2026-02-01T00:00:00.000Z' });
    await saveState(next);
    expect((await loadState()).state).toEqual(next);
  });

  it('persists across a fresh connection (same IndexedDB)', async () => {
    const state = sampleState();
    await saveState(state);
    resetDbConnectionForTests();
    expect((await loadState()).state).toEqual(state);
  });

  it('repairs stored data on load and surfaces warnings', async () => {
    const state = sampleState();
    await writeRaw({ ...state, transactions: [...state.transactions, { id: 'bad', amount: 'x' }] });
    const { state: loaded, warnings } = await loadState();
    expect(loaded?.transactions.map(t => t.id)).toEqual(['t1']);
    expect(warnings).toEqual(['Dropped 1 transaction(s) missing a valid date, amount or account.']);
  });

  it('a corrupt stored record → state null + warning, no throw, and a recoverable copy is kept', async () => {
    await writeRaw({ not: 'app data' });
    const result = await loadState();
    expect(result.state).toBeNull();
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/could not be read.*copy was kept/);

    // The unreadable record survives under a backup key, so a later save can't destroy it.
    const db = await openDB('localledger', 1);
    const keys = (await db.getAllKeys('appState')) as string[];
    const backupKey = keys.find(k => k.startsWith('financeAppState-unreadable-'));
    expect(backupKey).toBeDefined();
    expect(await db.get('appState', backupKey!)).toEqual({ not: 'app data' });
    db.close();
  });

  it('a non-object stored record → state null + warning', async () => {
    await writeRaw(['array', 'of', 'junk']);
    const result = await loadState();
    expect(result.state).toBeNull();
    expect(result.warnings).toHaveLength(1);
  });

  describe('legacy localStorage migration', () => {
    it('migrates legacy data into IndexedDB and removes the legacy key', async () => {
      const state = sampleState();
      storage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(state));

      expect(await loadState()).toEqual({ state, warnings: [] });
      expect(storage.getItem(LEGACY_STORAGE_KEY)).toBeNull();

      // Now served from IndexedDB, even with a fresh connection.
      resetDbConnectionForTests();
      expect((await loadState()).state).toEqual(state);
    });

    it('prefers IndexedDB data over legacy data when both exist', async () => {
      const idbState = sampleState();
      await saveState(idbState);
      storage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(makeState({ currency: 'USD', accounts: [] })));
      expect((await loadState()).state).toEqual(idbState);
    });

    it('ignores unreadable legacy data without throwing', async () => {
      storage.setItem(LEGACY_STORAGE_KEY, '{not json');
      expect(await loadState()).toEqual({ state: null, warnings: [] });
    });

    it('ignores legacy JSON that is not app data', async () => {
      storage.setItem(LEGACY_STORAGE_KEY, JSON.stringify({ theme: 'dark' }));
      expect(await loadState()).toEqual({ state: null, warnings: [] });
    });
  });

  it('clearState removes both the IndexedDB record and the legacy key', async () => {
    await saveState(sampleState());
    storage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(sampleState()));
    await clearState();
    expect(storage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
    expect(await loadState()).toEqual({ state: null, warnings: [] });
  });

  it('clearState on an empty database does not throw', async () => {
    await expect(clearState()).resolves.toBeUndefined();
  });
});
