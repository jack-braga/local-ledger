# Local Ledger — agent guide

Local-first personal finance PWA (Vite + React 18 + TypeScript strict + Tailwind/shadcn). All data lives in the
browser (IndexedDB); there is no backend. Deployed to GitHub Pages under `/local-ledger/` with `HashRouter`.

## Commands

```sh
npm run check          # typecheck → lint → test → build. Run before saying you're done.
npm test               # vitest, ~8s. Single file: npx vitest run src/utils/csvParser.test.ts
npm run test:coverage  # coverage report (html in coverage/)
npm run dev            # http://localhost:8080/local-ledger/
```

Lint is zero-warning clean and `noUnusedLocals` is on — keep it that way (prefix intentionally unused with `_`).

## Architecture (where things go)

```
src/types/finance.ts        Domain types (Transaction, Account, Category, CategoryRule, CategoryBudget, AppState)
src/state/financeReducer.ts THE ONLY way data changes: typed actions → pure reducer. Add a test per new action.
src/state/appState.ts       parseAppState: validates/repairs anything entering from IndexedDB or a JSON backup.
src/lib/db.ts               IndexedDB persistence (single record). Loads always go through parseAppState.
src/contexts/               FinanceContext (state + dispatch + debounced save), UIPreferencesContext (shared filters, localStorage)
src/utils/                  Pure, unit-tested logic — put new logic HERE, not in components:
  csvParser.ts              CSV import pipeline (headers → mapping → rows → duplicates → transactions)
  categoryMatcher.ts        Rule matching (single implementation; use createMatcher for bulk)
  transactionFilters.ts     Shared filters, search, sort, UNCATEGORIZED_FILTER_ID
  budgetCalculations.ts     Budget engine (net spend, month ranges, averages, pace, suggestions, recurring detection)
  budgetRange.ts            Shared date filter → whole months for the Budget page
  datePresets.ts            Calendar-aligned date presets shared by every page's filter
  insights.ts               Dashboard "this month" insights (pace vs usual, bills due, movers, merchants)
  similarTransactions.ts    "What was this?" — lookalike descriptions + category suggestion
  transactionForm.ts        Add/edit form state ↔ Transaction conversion and validation
src/lib/                    Small shared helpers: dates, format (currency), ids, banks, undoToast, budgetStatus
src/components/             App components; src/components/ui/ is generated shadcn — don't hand-edit unless necessary
src/pages/                  Route pages, lazy-loaded in App.tsx
src/test/                   setup.ts (polyfills, fake-indexeddb), factories.ts (test data builders), fixtures/, integration tests
```

## Invariants — breaking these causes real bugs

- **Amount sign**: `amount < 0` is an expense, `>= 0` income. Type is always derived (`getTransactionType`), never stored.
- **Dates**: `Transaction.date` is `toISOString()` of **local midnight** of the civil day. Never use
  `iso.split('T')[0]` / `slice(0, 10)` / `new Date('yyyy-MM-dd')` — they shift a day east/west of UTC.
  Use `src/lib/dates.ts` (`toDateInputValue`, `dateInputValueToIso`, `formatDisplayDate`, `compareIsoDesc`).
  Month bucketing uses `transactionMonthKey`.
- **Money display**: always `formatCurrency` / `formatCurrency0` from `src/lib/format.ts` (follows Settings → Currency).
- **IDs**: `createId('txn' | 'acc' | 'cat' | 'rule')` from `src/lib/ids.ts`. Never `Date.now()`-only ids.
- **State changes**: dispatch an action. Bulk work = one bulk action (`UPDATE_TRANSACTIONS`, `DELETE_TRANSACTIONS`,
  `SET_TRANSACTION_CATEGORIES`), never a loop of single dispatches. No-op actions must return the same state object.
- **Cascades** live in the reducer: deleting a category un-categorises its transactions and removes its rules/budget;
  deleting an account deletes its transactions.
- **External data** (JSON import, stored state) must go through `parseAppState`. Throw `InvalidStateError` for
  unrecognisable input rather than saving it.
- **Pure functions take `now`** as a parameter (no `new Date()` inside utils) so tests are deterministic.
- **Budgets** are monthly and use NET spend per category (refunds offset), clamped at 0. Averages use complete
  months only; the in-progress month is reported separately and judged by pace. See `docs/budgeting.md`.
- **One filter state for all pages**: Dashboard, Transactions and Budget read/write the same filters
  (`UIPreferencesContext`). Don't add page-private date/account pickers — add sections or quick buttons that
  set the shared filter.

## Testing conventions

- Every `src/utils`, `src/state`, `src/lib` change gets unit tests next to the file (`foo.ts` → `foo.test.ts`).
- Build data with `src/test/factories.ts` (`makeTransaction({ day: '2026-01-31', amount: -5 })`).
- Tests run with `TZ=Australia/Sydney` (east of UTC) on purpose — it exposes date-shift bugs. Don't change it.
- `*.test.ts` run in node; `*.test.tsx` run in jsdom. UI flows: `src/test/app.integration.test.tsx` renders the real
  `<App />` on fake IndexedDB and drives it with user-event; add a case there for new user-facing flows.
- CSV formats: add a fixture under `src/test/fixtures/` and a test in `csvParser.test.ts`.
  `cba-everyday.csv` intentionally has a BOM + CRLF — don't let an editor normalise it.

## Common tasks

- **New bank CSV format**: add to `Bank` type → `BANK_OPTIONS` (`lib/banks.ts`) → `getBankColumnMapping` → fixture + test.
- **New action**: add to `FinanceAction` union + `applyAction` switch + `financeReducer.test.ts`.
- **New persisted field**: extend `AppState` type, `createInitialState`, and `parseAppState` (with a default for old data).
- **New dashboard tile**: put the calculation in `utils/insights.ts` (pure, takes `now`), test it, render in
  `components/DashboardInsights.tsx`.

## Gotchas

- `HashRouter` + `base: '/local-ledger/'` (vite.config.ts) — links are `#/route`.
- PWA service worker caches aggressively; a stale UI after deploy is usually the SW. Users get updates on reload.
- Radix `Select` needs the polyfills in `src/test/setup.ts` under jsdom; the virtualised list is mocked in
  integration tests (jsdom has no layout).
- Avoid infinite CSS animations on interactive elements (they break automation and reduced-motion users) —
  use `motion-safe:` variants.
