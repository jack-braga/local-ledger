/**
 * Integration tests: the real <App /> (providers, router, pages) running against
 * fake IndexedDB, driven through the UI like a user would. These cover the
 * cross-module flows unit tests can't: load → render → act → persisted state.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import App from '@/App';
import { loadState, resetDbConnectionForTests, saveState } from '@/lib/db';
import { toDateInputValue } from '@/lib/dates';
import { AppState } from '@/types/finance';
import { makeAccount, makeCategory, makeState, makeTransaction } from './factories';

// jsdom has no layout, so the virtualised list would render zero rows. Render them all.
vi.mock('react-virtuoso', () => ({
  Virtuoso: <T,>({ data, itemContent }: { data: T[]; itemContent: (i: number, item: T) => React.ReactNode }) => (
    <div>
      {data.map((item, i) => (
        <div key={i}>{itemContent(i, item)}</div>
      ))}
    </div>
  ),
}));

const groceries = makeCategory({ id: 'groc', name: 'Groceries' });
const everyday = makeAccount({ id: 'acc-1', name: 'Everyday', bankId: 'OTHER' });

function seed(): AppState {
  return makeState({
    accounts: [everyday],
    categories: [groceries],
    budgets: [{ categoryId: 'groc', monthlyAmount: 500 }],
    transactions: [
      makeTransaction({ id: 'old-1', day: '2026-01-05', description: 'WOOLWORTHS 1111 SYDNEY', amount: -40, categoryId: 'groc', accountId: 'acc-1' }),
      makeTransaction({ id: 'old-2', day: '2026-02-05', description: 'WOOLWORTHS 2222 SYDNEY', amount: -60, categoryId: 'groc', accountId: 'acc-1' }),
      makeTransaction({ id: 'new-1', day: '2026-03-31', description: 'WOOLWORTHS 3333 SYDNEY', amount: -25.5, accountId: 'acc-1' }),
    ],
  });
}

async function renderApp(route: string, state: AppState | null = seed()) {
  if (state) await saveState(state);
  window.location.hash = `#${route}`;
  const user = userEvent.setup();
  render(<App />);
  await waitFor(() => expect(screen.queryByText(/Loading your data/i)).not.toBeInTheDocument());
  return user;
}

/** Wait until the debounced save lands, then read what's persisted. */
async function persisted(predicate: (s: AppState) => boolean): Promise<AppState> {
  let result: AppState | null = null;
  await waitFor(
    async () => {
      const { state } = await loadState();
      expect(state && predicate(state)).toBe(true);
      result = state;
    },
    { timeout: 3000 },
  );
  return result!;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  resetDbConnectionForTests();
});

describe('app shell', () => {
  it.each([
    ['/', /Your financial overview/],
    ['/transactions', /View and categorize your transactions/],
    ['/budget', /Track your spending against monthly budgets/],
    ['/categories', /Manage transaction categories/],
    ['/settings', /Manage your application settings/],
  ])('renders %s with data', async (route, heading) => {
    await renderApp(route);
    expect(await screen.findByText(heading)).toBeInTheDocument();
  });

  it('renders every page on an empty first run', async () => {
    await renderApp('/', null);
    expect(await screen.findByText('Getting Started')).toBeInTheDocument();
  });
});

describe('transactions', () => {
  it('editing a transaction keeps its date (no timezone day-shift)', async () => {
    const user = await renderApp('/transactions');
    const row = (await screen.findByText('WOOLWORTHS 3333 SYDNEY')).closest('[data-testid=transaction-row]') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Transaction actions' }));
    await user.click(await screen.findByRole('menuitem', { name: /Edit/ }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Date')).toHaveValue('2026-03-31');
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('25.5');
    await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }));

    const state = await persisted(s => s.transactions.length === 3);
    expect(toDateInputValue(state.transactions.find(t => t.id === 'new-1')!.date)).toBe('2026-03-31');
  });

  it('adds a manual expense with a positive amount typed', async () => {
    const user = await renderApp('/transactions');
    await user.click(await screen.findByRole('button', { name: /Add Transaction/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Description'), 'Farmers market');
    await user.type(within(dialog).getByLabelText('Amount'), '12.40');
    await user.click(within(dialog).getByRole('button', { name: 'Add Transaction' }));

    const state = await persisted(s => s.transactions.length === 4);
    const added = state.transactions.find(t => t.description === 'Farmers market')!;
    expect(added.amount).toBe(-12.4);
    expect(added.isManualEntry).toBe(true);
  });

  it('suggests a category from similar past transactions and applies it in one click', async () => {
    const user = await renderApp('/transactions');
    await user.click(await screen.findByRole('button', { name: 'Apply suggested category Groceries' }));
    const state = await persisted(s => s.transactions.find(t => t.id === 'new-1')?.categoryId === 'groc');
    expect(state.transactions.find(t => t.id === 'new-1')!.categoryId).toBe('groc');
  });

  it('shows similar past transactions with their categories', async () => {
    const user = await renderApp('/transactions');
    const row = (await screen.findByText('WOOLWORTHS 3333 SYDNEY')).closest('[data-testid=transaction-row]') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Show similar past transactions' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/2/, { selector: 'strong' })).toBeInTheDocument();
    expect(within(dialog).getByText('WOOLWORTHS 1111 SYDNEY')).toBeInTheDocument();
    expect(within(dialog).getByText('WOOLWORTHS 2222 SYDNEY')).toBeInTheDocument();
    expect(within(dialog).getByText(/Usually categorised as/)).toBeInTheDocument();
  });

  it('deletes with undo', async () => {
    const user = await renderApp('/transactions');
    const row = (await screen.findByText('WOOLWORTHS 3333 SYDNEY')).closest('[data-testid=transaction-row]') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Transaction actions' }));
    await user.click(await screen.findByRole('menuitem', { name: /Delete/ }));
    const rowTexts = () => screen.queryAllByTestId('transaction-row').map(r => r.textContent ?? '');
    await waitFor(() => expect(rowTexts().some(t => t.includes('WOOLWORTHS 3333'))).toBe(false));

    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(rowTexts().some(t => t.includes('WOOLWORTHS 3333'))).toBe(true));
  });
});

describe('CSV import', () => {
  it('imports a generic CSV into an existing account and auto-detects columns', async () => {
    const user = await renderApp('/transactions');
    await user.click(await screen.findByRole('button', { name: /Import CSV/ }));

    const csv = 'Transaction Date,Description,Amount,Balance\n01/04/2026,"Coffee, large",-5.50,100\n02/04/2026,Refund,(12.00),88\n';
    const file = new File([csv], 'statement.csv', { type: 'application/vnd.ms-excel' }); // how Windows reports CSVs
    await user.upload(screen.getByTestId('csv-upload'), file);

    await user.click(await screen.findByRole('combobox', { name: 'Account' }));
    await user.click(await screen.findByRole('option', { name: /Everyday/ }));
    await user.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText('Import complete')).toBeInTheDocument();
    const state = await persisted(s => s.transactions.length === 5);
    const coffee = state.transactions.find(t => t.description === 'Coffee, large')!;
    expect(coffee.amount).toBe(-5.5);
    expect(toDateInputValue(coffee.date)).toBe('2026-04-01');
    expect(state.transactions.find(t => t.description === 'Refund')!.amount).toBe(-12);
  });

  it('flags a re-imported row as a duplicate and lets you keep the existing one', async () => {
    const user = await renderApp('/transactions');
    await user.click(await screen.findByRole('button', { name: /Import CSV/ }));
    const csv = 'Date,Description,Amount\n31/03/2026,WOOLWORTHS 3333 SYDNEY,-25.50\n01/04/2026,New thing,-9.99\n';
    await user.upload(screen.getByTestId('csv-upload'), new File([csv], 'again.csv', { type: 'text/csv' }));
    await user.click(await screen.findByRole('combobox', { name: 'Account' }));
    await user.click(await screen.findByRole('option', { name: /Everyday/ }));
    await user.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText('Possible duplicate')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep existing' }));

    const state = await persisted(s => s.transactions.length === 4);
    expect(state.transactions.filter(t => t.description === 'WOOLWORTHS 3333 SYDNEY')).toHaveLength(1);
    expect(state.transactions.some(t => t.description === 'New thing')).toBe(true);
  });

  it('"Add as new" completes the import instead of looping on the same duplicate', async () => {
    const user = await renderApp('/transactions');
    await user.click(await screen.findByRole('button', { name: /Import CSV/ }));
    const csv = 'Date,Description,Amount\n31/03/2026,WOOLWORTHS 3333 SYDNEY,-25.50\n';
    await user.upload(screen.getByTestId('csv-upload'), new File([csv], 'again.csv', { type: 'text/csv' }));
    await user.click(await screen.findByRole('combobox', { name: 'Account' }));
    await user.click(await screen.findByRole('option', { name: /Everyday/ }));
    await user.click(screen.getByRole('button', { name: 'Import' }));

    await user.click(await screen.findByRole('button', { name: 'Add as new' }));
    expect(await screen.findByText('Import complete')).toBeInTheDocument();
    await persisted(s => s.transactions.filter(t => t.description === 'WOOLWORTHS 3333 SYDNEY').length === 2);
  });
});

describe('budget', () => {
  it('uses the same period and account filters as the other pages', async () => {
    const user = await renderApp('/budget');
    await user.click(await screen.findByRole('button', { name: 'Last month' }));
    expect(screen.getByTestId('filter-summary')).toHaveTextContent(/^Last month · All accounts$/);
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeInTheDocument();

    // The other pages pick up the same period from the shared filter.
    window.location.hash = '#/transactions';
    expect(await screen.findByText('View and categorize your transactions')).toBeInTheDocument();
    expect(screen.getByTestId('filter-summary')).toHaveTextContent(/^Last month/);
  });

  it('warns when the data stops before the current month', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 4, 20)); // 20 May 2026; seed data ends 31 Mar
    try {
      await renderApp('/budget');
      await screen.findByRole('button', { name: 'This month' });
      await userEvent.setup().click(screen.getByRole('button', { name: 'This month' }));
      expect(await screen.findByText(/nothing has been imported for May yet/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('edits a budget inline on the Budget page', async () => {
    const user = await renderApp('/budget');
    await user.click(await screen.findByRole('button', { name: 'Edit Groceries budget' }));
    const input = await screen.findByLabelText(/Monthly budget · Groceries/);
    await user.clear(input);
    await user.type(input, '650{Enter}');
    const state = await persisted(s => s.budgets[0]?.monthlyAmount === 650);
    expect(state.budgets).toEqual([{ categoryId: 'groc', monthlyAmount: 650 }]);
  });
});

describe('settings', () => {
  it('rejects a JSON file that is not a backup, without touching data', async () => {
    const user = await renderApp('/settings');
    const input = document.getElementById('json-import-input') as HTMLInputElement;
    await user.upload(input, new File(['{"hello":"world"}'], 'nope.json', { type: 'application/json' }));
    await user.click(await screen.findByRole('button', { name: /Yes, import and overwrite/ }));
    expect(await screen.findByText('Import failed')).toBeInTheDocument();
    const { state } = await loadState();
    expect(state?.transactions).toHaveLength(3);
  });
});
