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
- **Code-split the bundle** — the production chunk is > 500 kB; lazy-load routes/charts.
- **Normalise transaction dates to civil `yyyy-MM-dd` at import.** Dates are currently
  stored as UTC instants (`toISOString()`), so month bucketing follows the runtime
  timezone; a boundary-day transaction viewed in a very different timezone can fall in an
  adjacent month. Storing the civil date makes bucketing timezone-invariant. Note this
  touches all date display/sorting and needs a data migration, so it's deliberately out of
  scope for the budgeting work.

## 4. Budget UX polish (next stage)

Deliberately deferred from the current pass (which was functional-not-polished). Surfaced
by review:

- **Inline budget add/edit on the Budget page** (today budgets are only set via the
  Categories dialog).
- **Rollover/average help text and tooltips** at the point of use.
- **Surface snapping**: when the shared date filter is snapped to whole months, say so
  ("showing Mar–Aug, snapped from 15 Mar–20 Aug").
- **Account filter on the Budget page**: label it clearly ("Filtered to CBA — change on
  Transactions") and/or allow changing/clearing it here; today it's a bare badge.
- **Persist the budget review range** in UI preferences, like the other cross-page filters.
- **Non-colour status signalling**: the per-category progress bars distinguish
  under/warning/danger by colour only — add an icon or label for colour-blind users (WCAG
  1.4.1). The "Over" badge already covers >100%.
- **One shared currency formatter** — overview cards use grouped `toLocaleString`, rows use
  `toFixed`; unify them.
- **Chart label handling** for long/many category names (angled labels currently clip).
- **Handle a one-sided shared date filter** (only a start or only an end) when seeding the
  Budget range, instead of falling back to the default.
