# Local Ledger

A **local-first personal finance** app. Import your bank CSVs, categorise transactions
with rules, set monthly budgets, and see where your money goes — all in your browser.
Nothing leaves your device: every transaction is stored locally in IndexedDB, there is
no backend and no account to sign up for.

It's a PWA, so you can install it and use it offline.

## Features

- **CSV import** with a guided wizard and per-bank column handling (CBA, CBA credit card,
  St.George, and a generic mapping), including duplicate detection.
- **Categories & rules** — auto-categorise transactions by matching descriptions
  (contains / regex, income/expense/all), with drag-to-reorder priority.
- **Transactions** — a fast virtualised list with filtering, bulk edit, merge, and copy.
- **Budgets** — set a monthly budget per category and track spending against it, including
  an "average month" view across a date range (see [docs/budgeting.md](docs/budgeting.md)).
- **Dashboard** — net worth over time, income vs expenses, cash flow, category totals,
  budget health, and recurring-expense detection.
- **Your data, portable** — export/import the whole state as a JSON file.

Filters (date range, accounts, categories, type) persist and are shared across the
Dashboard and Transactions pages.

## Tech stack

- **Vite** + **React 18** + **TypeScript**
- **Tailwind CSS** + **shadcn/ui** (Radix primitives)
- **Recharts** for charts, **react-virtuoso** for the transaction list
- **idb** (IndexedDB) for persistence, **papaparse** for CSV, **date-fns** for dates
- **vite-plugin-pwa** for offline/installable support
- **Vitest** for unit tests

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
| `npm run deploy` | Publish `dist/` to GitHub Pages (`gh-pages`) |

## How it works

On first load the app hydrates its state from IndexedDB (migrating any older
`localStorage` data), and saves back — debounced — on every change. The whole app state
(`transactions`, `accounts`, `categories`, `rules`, `budgets`, plus currency/version)
is a single object managed by a reducer in `src/contexts/FinanceContext.tsx`.

Routing uses `HashRouter` so the app works as a static site on GitHub Pages.

## Testing & CI

Unit tests focus on the pure calculation code (see `src/utils/*.test.ts`). GitHub Actions
(`.github/workflows/ci.yml`) runs typecheck → lint → test → build on every push and PR;
`main` is deployed to GitHub Pages by `.github/workflows/deploy.yml`.

## Project layout

```
src/
  components/        UI components (charts, import wizard, filters, shadcn ui/)
  contexts/          FinanceContext (app state) and UIPreferencesContext (shared filters)
  lib/               db (IndexedDB), utils, budget status helpers
  pages/             Dashboard, Transactions, Budget, Categories, Settings
  types/             finance domain types
  utils/             budget calculations, CSV parsing, category matching (+ tests)
```

## Roadmap

Planned but not yet built — see [ROADMAP.md](ROADMAP.md). Highlights: non-monthly budget
cadences (weekly/fortnightly/quarterly/yearly) and budget rollover / sinking funds.
