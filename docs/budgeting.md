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

## Choosing the period (shared with Dashboard and Transactions)

The Budget page has **no date or account control of its own** — it uses the same filters as the
Dashboard and Transactions pages, so all three always show the same period and accounts. The
buttons at the top (*This month, Last month, 3 / 6 / 12 months, All time*) and the ‹ › month
stepper simply set that shared filter; the Filters card below them is the same card as on the other
pages (minus the type/category filters, which don't apply to budgets).

Budgets are monthly, so any date range is **widened to the whole months it touches**
(e.g. 15 Nov – 10 Dec reviews November and December). *All time* reviews every month from your first
transaction to now. The shared presets are calendar-aligned everywhere — "Last 3 months" in mid-December
means 1 October – 31 December on every page.

If your latest transaction is more than a few days old, the page says so: when you haven't imported
this month's statements yet, "this month" figures are low for a boring reason, not because you're
under budget.

## This month

For the current month, each category you see spent vs budget, what's left, a **daily allowance**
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

- **Accounts** — budgets are computed only from the selected accounts (e.g. just the spending
  accounts, leaving out savings and investments).
- **Date range** — sets the months reviewed (see *Choosing the period* above).

Transaction-type and category filters are hidden on the Budget page — budgeting is inherently
per-category and expense-side — but they stay applied on the other pages.

## Status

| Period | Green "On track" | Amber "Ahead of pace" | Red "Over" |
| --- | --- | --- | --- |
| A finished month, or an average of finished months | ≤ 100% of budget | — | > 100% |
| The in-progress month | spending at or below an even pace (+10% tolerance) | spending faster than an even pace | > 100% |

So 96% of budget for a finished month is simply *on track* (fixed costs like rent and subscriptions
always sit near 100%), while 60% used by the 5th is flagged as *ahead of pace*. When a category is
over, the row says by how much ("$219 over per month on average (283%)") and the bar shows a tick
where the budget ran out.

### Weekly and fortnightly bills

Budgets are per calendar month, but a weekly bill lands 4 or 5 times a month. A $325/week rent
budgeted at $1,410/month (= 325 × 52 ÷ 12) reads *over* in 5-payment months and *under* in
4-payment months, even though it is exactly on budget across the year. Use the multi-month
(average) view for these categories; native weekly/fortnightly budgets are on the
[roadmap](../ROADMAP.md).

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
- `src/utils/budgetRange.ts` — maps the shared date filter to whole months.
- `src/utils/datePresets.ts` — the calendar-aligned presets shared by every page's date filter.
- `src/components/BudgetAmountEditor.tsx` — the inline set/edit/remove popover.
- `src/pages/Budget.tsx` — the Budget page UI.
