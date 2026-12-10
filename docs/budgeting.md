# Budgeting

Local Ledger lets you set a **monthly budget per category** and track your spending
against it. This document explains how the numbers are calculated so the figures on the
Budget page and Dashboard are predictable.

## Setting a budget

Set budgets right on the **Budget** page: the pencil on a category edits or removes its budget,
and **Unbudgeted Spending** has a *Set budget* button pre-filled with a suggestion — your average
monthly spend in that category over the last 3 complete months, rounded up to the nearest $10.
(You can also set it from the category dialog in **Categories & Rules**.) Budgets are stored per category:

```ts
interface CategoryBudget {
  categoryId: string;
  monthlyAmount: number; // per calendar month, in the app's base currency
}
```

## What counts as "spent" — NET spending

A category's spend for a month is the **net** of its transactions: expenses minus any
refunds or credits in that category.

> A $100 purchase and a $30 refund in the same category ⇒ **$70 spent**.

If the net is an inflow (credits exceed debits), spend is **clamped to $0** rather than
shown as negative. This matches the "Totals by Category" chart on the Dashboard, so the
same category reads consistently everywhere.

### ⚠️ Caveat: transfers and credit-card payments

Because spend is net, a **transfer** or a **credit-card payment** that lands in a
*spending* category will offset real spend and understate that category. The app has no
dedicated transfer type, so keep transfers and card payments **uncategorised** or in a
category you don't budget. (An explicit "exclude from budgets" flag is on the
[roadmap](../ROADMAP.md).)

## This month (the default view)

The Budget page opens on **This month**, because "how am I doing right now?" is the question most
visits ask. For each category you see spent vs budget, what's left, a **daily allowance**
(left ÷ days remaining, counting today), and — when you're spending faster than an even pace —
the **projected month-end** spend at the current rate. A marker on each bar shows where an even
pace would be today. The projection is a straight line, so treat it as a guide: lumpy costs (rent on
the 1st) make early-month projections pessimistic.

Uncategorised expenses can't count against any budget, so the page shows how much uncategorised
spend falls in the range, with a shortcut to categorise it.

## Reviewing a range: the "average month"

Budgets are monthly, but spending is lumpy — a car budget of $100/month might see one
$400 mechanic bill and nothing for months. The Budget page lets you pick a **whole-month
range** (This month / last 3 / 6 / 12 / this year / a custom month-to-month span) and
shows two things at once:

- **Per month** — each month compared to the budget. The $400 mechanic month reads as
  **over** (400%).
- **Average month** — total spend ÷ number of complete months, compared to the budget.
  $400 over 6 months ⇒ **$67/month**, comfortably **under** the $100 budget.

The **in-progress current month is excluded from the average** (a half-finished month
would otherwise drag it down). It's shown separately instead — as a "This month so far" tile and a
line under each category — so a bad current month is never hidden by a good average. Future months
in a custom range count as neither spent nor budgeted.

The headline tiles in a multi-month view are all **per-month** figures (monthly budget, average
month spent, this month so far, categories over on average) so they line up with the rows.

### Ranges snap to whole months

Budget review always operates on whole months, because comparing a partial period
(e.g. 17 days) against a full-month target is meaningless. If you arrive with the shared
date filter set to an arbitrary range, the Budget page **snaps it to the whole months it
covers** — this is a one-way display transform and never changes the shared filter.

## Shared filters

The Budget page respects two of the cross-page filters:

- **Accounts** — budgets are computed only from the selected accounts.
- **Date range** — until you pick a range on the Budget page itself, the page follows the shared
  date filter (snapped to whole months); with no date filter it shows This month. Once you choose
  a range here it's remembered; **Reset** goes back to following the filter. (Older versions saved
  the range automatically on first visit, which froze it — that saved value is now ignored.)

Transaction-type and category filters are intentionally ignored here — budgeting is
inherently per-category and expense-side.

## Status thresholds

Progress colour is driven by percent of budget used:

| Used | Status |
| --- | --- |
| < 75% | under (green) |
| 75–90% | warning (amber) |
| 90–100% | danger (red) |
| > 100% | over (red) |

## Recurring expenses

The Dashboard surfaces likely **recurring expenses** by grouping similar descriptions and
keeping groups with a stable amount that repeat weekly, fortnightly, or monthly. The
"Est. monthly" total normalises each to a **monthly-equivalent** (e.g. a weekly $10 charge
counts as ≈ $43/month), so non-monthly items are no longer undercounted.

## Where the code lives

- `src/utils/budgetCalculations.ts` — all pure math (spend index, ranges, status,
  averaging, recurring detection). Unit-tested in `budgetCalculations.test.ts`.
- `src/lib/budgetStatus.ts` — status → colour class helpers shared by the Budget page and
  Dashboard.
- `src/utils/budgetRange.ts` — range presets and seeding from the shared date filter.
- `src/components/BudgetAmountEditor.tsx` — the inline set/edit/remove popover.
- `src/pages/Budget.tsx` — the Budget page UI.
