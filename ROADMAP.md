# Roadmap

Wanted features that are intentionally **not built yet**. Captured here so the decision to
defer them is explicit rather than forgotten.

## 1. Non-monthly budget cadences (period engine)

**Want:** budget a category per **day / week / fortnight / quarter / year**, not just per
month. This matters in Australia, where pay is often fortnightly and utilities are
quarterly.

**Why deferred:** a full period engine (proration across partial periods, period anchors,
cadence-aware averaging) is a significant rewrite and risked stalling the current
hardening work. Monthly is the universal backbone that every major app builds on, so we
shipped monthly-only first.

**Sketch of the eventual design:**
- A lightweight first step: keep storing one canonical `monthlyAmount`, but let the user
  **enter** the budget in a friendlier unit ("$X per fortnight / quarter / year") and
  convert to monthly on save. Gets most of the value with none of the engine.
- The fuller version: extend `CategoryBudget` with `{ amount, cadence, anchorDate }` and
  normalise everything to a **per-day rate** (`amount / meanDaysForCadence`) so any budget
  compares cleanly against any review range. Mean period lengths derived from `365.2425`
  keep monthly/quarterly/yearly mutually consistent.
- Keep the calc engine consuming a plain `[start, end]` range (it already does), with
  "snap to period" as a pure UI transform — that decouples arbitrary vs snapped ranges
  from the math.

## 2. Budget rollover / sinking funds

**Want:** carry a category's unused (or overspent) budget into the next month, so money
for lumpy bills (quarterly power, annual insurance/rego) visibly accrues.

**Why deferred:** the original implementation accrued from the earliest transaction in
history (not from when the budget started), producing meaningless numbers, and it was
O(categories × months × transactions). Rather than patch it, we removed it and shipped the
**average-month** view instead, which answers the retrospective question ("what do I
typically spend?") this app is built around.

**Sketch of the eventual design:**
- Add a **budget start month** so rollover only accrues from when the budget begins.
- Frame it as a **monthly sinking fund**: an annual/quarterly cost divided into a monthly
  accrual that carries forward, so a lumpy bill stops generating false "over" alarms.
- Keep it as an opt-in per-category toggle, separate from the average-month lens (they
  answer different questions — prospective funding vs retrospective typical spend).

## 3. Smaller hardening items

- **"Exclude from budgets" flag** on categories (or a transfer type) so credit-card
  payments / transfers can't offset net spend in a budgeted category. See the caveat in
  [docs/budgeting.md](docs/budgeting.md).
- **Detect quarterly / annual recurring expenses** (current detection only spans weekly →
  monthly), to surface exactly the lumpy non-monthly bills budgeting struggles with.
- **Normalise transaction dates to civil `yyyy-MM-dd` at import.** Dates are currently
  stored as UTC instants (`toISOString()`), so month bucketing follows the runtime
  timezone; a boundary-day transaction viewed in a very different timezone can fall in an
  adjacent month. Storing the civil date makes bucketing timezone-invariant. Note this
  touches all date display/sorting and needs a data migration, so it's deliberately out of
  scope for the budgeting work.

## 4. Budget & Dashboard UX polish

Completed in the UX polish stage:

- ✅ Point-of-use help (average-month tooltip) on the Budget page.
- ✅ Surface snapping when the shared date filter isn't month-aligned.
- ✅ Labelled account-filter indicator on the Budget page (with a "change on Transactions" hint).
- ✅ Persist the budget review range in UI preferences.
- ✅ Non-colour status signalling — icon + label per status (WCAG 1.4.1).
- ✅ Shared currency formatter (`src/lib/format.ts`) — fixes the 3-decimal projection and
  unifies `toLocaleString`/`toFixed` across pages.
- ✅ Chart label truncation for long category names.
- ✅ Handle a one-sided shared date filter when seeding the Budget range.
- ✅ Clearer Budget chart encoding (grey budget vs category-coloured spent) + meaningful caption.
- ✅ Dashboard: relabel Net Worth → Net / Cumulative Cash Flow (no starting balances);
  replace the 2-slice donut with an Income/Expenses/Net summary; income/expense toggle on
  Totals by Category; net line on Cash Flow; tidy the cumulative-cash-flow chart (dots/legend).

- ✅ Inline budget add/edit on the Budget page, with suggested amounts from recent spending.
- ✅ Budget page defaults to *This month* with pace, daily allowance and projected month end;
  multi-month tiles are per-month figures that match the rows; future months no longer inflate
  "Remaining"; uncategorised spend that budgets can't see is called out.
- ✅ Route-level code splitting (entry chunk 1.1 MB → 360 kB).

## 5. Ideas from the Dec 2026 review

Not built yet — see the review notes for rationale.

- **Account balances** (an opening balance per account, or the bank's running-balance column,
  which imports already read) → unlocks real net worth, "months of expenses covered", and
  a true cash runway.
- **"Create rule from this transaction"** in the row menu and the similar-transactions dialog,
  pre-filled with the merchant key.
- **Transfer detection**: pair equal-and-opposite transactions across accounts within a few days
  and exclude them from spending (fixes the net-spend caveat in docs/budgeting.md).
- **Split transactions** (one Costco shop → groceries + household).
- **Monthly review flow**: a guided "close the month" checklist — categorise the rest, check
  budgets, note anything unusual.
- **Encrypted backup** to a file or cloud folder on a schedule (data lives only in one browser today).
- **Tags** in addition to categories (e.g. `#holiday-2026` across categories).
- **E2E tests in a real browser** (Playwright) for the PWA/offline path, which jsdom can't cover.
