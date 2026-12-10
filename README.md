# Local Ledger

A **local-first personal finance** app. Import your bank CSVs, categorise transactions
with rules, set monthly budgets, and see where your money goes — all in your browser.
Nothing leaves your device: every transaction is stored locally in IndexedDB, there is
no backend and no account to sign up for.

It's a PWA, so you can install it and use it offline.

## Features

- **CSV import** with a guided wizard and per-bank column handling (CBA, CBA credit card,
  St.George, and auto-detected columns for other banks). Date formats are detected per file
  (day-first, ISO or US), accounting negatives / CR / DR are understood, and likely duplicates
  are reviewed one by one (or all skipped at once) before anything is saved. Imports can be undone.
- **Categories & rules** — auto-categorise transactions by matching descriptions
  (contains / regex, income/expense/all), ordered by priority, with per-rule match counts and
  "apply all rules to uncategorised".
- **Transactions** — a fast virtualised list with filtering (including an *Uncategorised* filter),
  search across description/notes/category/amount, bulk edit, notes, and delete with undo.
- **"What was this?"** — for any transaction, see past transactions with a similar description, how
  you categorised them and any notes; uncategorised rows show a one-click category suggestion.
- **Budgets** — set a monthly budget per category (inline, with suggestions from your recent
  spending) and track it: this month with pace and a safe-to-spend-per-day figure, or an
  "average month" view across a range (see [docs/budgeting.md](docs/budgeting.md)).
- **Dashboard** — this month vs your usual pace, bills due in the next 14 days, safe to spend,
  biggest category changes, cumulative cash flow, income vs expenses, cash flow, category totals,
  largest expenses, top merchants, budget progress and recurring-expense detection.
- **Your data, portable** — export/import the whole state as a JSON file.

Filters (date range, accounts, categories, type) persist and are shared across the
Dashboard and Transactions pages.

## Tech stack

- **Vite** + **React 18** + **TypeScript**
- **Tailwind CSS** + **shadcn/ui** (Radix primitives)
- **Recharts** for charts, **react-virtuoso** for the transaction list
- **idb** (IndexedDB) for persistence, **papaparse** for CSV, **date-fns** for dates
- **vite-plugin-pwa** for offline/installable support
- **Vitest** + Testing Library (jsdom) + fake-indexeddb for unit and integration tests

## Getting started

Requires Node.js 20+ and npm.

```sh
npm install       # install dependencies
npm run dev       # start the dev server (http://localhost:8080)
```

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Production build to `dist/` |
| `npm run preview` | Preview the production build |
| `npm run typecheck` | Type-check with `tsc` (no emit) |
| `npm run lint` | Run ESLint |
| `npm test` | Run the Vitest suite once |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run test:coverage` | Run tests with a coverage report |
| `npm run check` | Typecheck → lint → test → build (what CI runs) |
| `npm run deploy` | Publish `dist/` to GitHub Pages (`gh-pages`) |

## How it works

On first load the app hydrates its state from IndexedDB (migrating any older
`localStorage` data), validating and repairing it on the way in (`src/state/appState.ts`), and
saves back — debounced, and flushed when the tab is hidden or closed — on every change. It also
asks the browser for persistent storage so your data isn't evicted. The whole app state
(`transactions`, `accounts`, `categories`, `rules`, `budgets`, plus currency/version) is a single
object changed only through the reducer in `src/state/financeReducer.ts`.

Routing uses `HashRouter` so the app works as a static site on GitHub Pages.

## Testing & CI

~600 tests: unit tests next to every pure module (`src/{utils,state,lib}/*.test.ts`, with CSV
fixtures in `src/test/fixtures/`), plus integration tests (`src/test/app.integration.test.tsx`)
that render the real app on fake IndexedDB and drive import, editing, suggestions, budgets and
backup restore through the UI. Tests run in the `Australia/Sydney` timezone on purpose. GitHub Actions
(`.github/workflows/ci.yml`) runs typecheck → lint → test → build on every push and PR;
`main` is deployed to GitHub Pages by `.github/workflows/deploy.yml`.

## Project layout

```
src/
  components/        UI components (charts, import wizard, dialogs, filters, shadcn ui/)
  contexts/          FinanceContext (state + persistence) and UIPreferencesContext (shared filters)
  state/             financeReducer (all data changes) and appState (validation/repair)
  lib/               db (IndexedDB), dates, currency format, ids, small helpers
  pages/             Dashboard, Transactions, Budget, Categories, Settings (lazy-loaded)
  types/             finance domain types
  utils/             pure logic: CSV import, rules, filters, budgets, insights, similar transactions
  test/              test setup, data factories, CSV fixtures, integration tests
```

Working on the code (human or AI agent)? Read [CLAUDE.md](CLAUDE.md) first — it lists the
invariants (amount signs, date storage, currency formatting) that are easy to break.

## Roadmap

Planned but not yet built — see [ROADMAP.md](ROADMAP.md). Highlights: non-monthly budget
cadences (weekly/fortnightly/quarterly/yearly) and budget rollover / sinking funds.
