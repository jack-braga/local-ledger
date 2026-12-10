import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useFinance } from '@/contexts/FinanceContext';
import { useUIPreferences } from '@/contexts/UIPreferencesContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { TransactionFiltersComponent } from '@/components/TransactionFilters';
import { CategoryDot } from '@/components/CategorySelect';
import { BudgetAmountEditor } from '@/components/BudgetAmountEditor';
import { cn } from '@/lib/utils';
import { budgetProgressColorClass, budgetTextColorClass, budgetStatusMeta } from '@/lib/budgetStatus';
import { formatCurrency, formatCurrency0 } from '@/lib/format';
import { ChevronDown, ChevronLeft, ChevronRight, Wallet, AlertTriangle, Info, Pencil, Plus, Tags, CalendarClock } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { BudgetStatusLevel, Category } from '@/types/finance';
import {
  buildSpendIndex,
  enumerateMonths,
  calculateAllRangeBudgetStatuses,
  calculateOverallAdherence,
  netSpentInMonth,
  toMonthKey,
  transactionMonthKey,
  monthPace,
  daysLeftInMonth,
  monthElapsedFraction,
  suggestMonthlyBudget,
  MONTH_ABBR,
  RangeBudgetStatus,
} from '@/utils/budgetCalculations';
import { budgetMonthsForFilter, rangeLabel, isDateFilterSnapped, formatFilterRange, monthsBack } from '@/utils/budgetRange';
import { DEFAULT_FILTERS, UNCATEGORIZED_FILTER_ID } from '@/utils/transactionFilters';
import { DatePresetId, isSingleWholeMonth, matchDatePreset, presetDateRange, shiftWholeMonth } from '@/utils/datePresets';

/** Quick period buttons on the Budget page. They set the SHARED date filter (same as Dashboard/Transactions). */
const QUICK_PERIODS: { id: DatePresetId | 'all'; label: string }[] = [
  { id: 'thisMonth', label: 'This month' },
  { id: 'lastMonth', label: 'Last month' },
  { id: 'last3Months', label: '3 months' },
  { id: 'last6Months', label: '6 months' },
  { id: 'last12Months', label: '12 months' },
  { id: 'all', label: 'All time' },
];

/** Data older than this (days before today) triggers the "import recent statements" notice. */
const STALE_DATA_DAYS = 3;

/** Months used to suggest a starting budget for a category. */
const SUGGESTION_LOOKBACK_MONTHS = 3;

function StatusLabel({ level }: { level: BudgetStatusLevel }) {
  const { label, Icon } = budgetStatusMeta(level);
  return (
    <span className={cn('flex items-center gap-1 text-xs font-medium', budgetTextColorClass(level))}>
      <Icon className="h-3.5 w-3.5" />
      <span className="hidden sm:inline">{label}</span>
    </span>
  );
}

/** Progress bar with an optional "even pace" marker at the elapsed fraction of the month. */
function BudgetBar({
  percent,
  level,
  paceFraction,
  label,
}: {
  percent: number;
  level: BudgetStatusLevel;
  paceFraction?: number;
  label: string;
}) {
  // Over budget: the bar is full and a tick marks where the budget ran out, so
  // 105% and 280% look different.
  const budgetMark = percent > 100 ? 100 / percent : undefined;
  return (
    <div className="relative">
      <Progress value={Math.min(percent, 100)} aria-label={label} className={cn('h-3', budgetProgressColorClass(level))} />
      {budgetMark !== undefined && (
        <div
          className="absolute -top-1 -bottom-1 w-0.5 bg-background rounded"
          style={{ left: `${budgetMark * 100}%` }}
          title="Budget"
          aria-hidden
        />
      )}
      {paceFraction !== undefined && paceFraction < 1 && (
        <div
          className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-foreground/60 rounded"
          style={{ left: `${paceFraction * 100}%` }}
          title="Where an even pace would be today"
          aria-hidden
        />
      )}
    </div>
  );
}

function Tile({
  label,
  value,
  hint,
  valueClass,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  valueClass?: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription className="text-xs">{label}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className={cn('text-xl md:text-2xl font-bold font-mono', valueClass)}>{value}</div>
        {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
      </CardContent>
    </Card>
  );
}

export default function Budget() {
  const { state, dispatch } = useFinance();
  const { filters, setFilters } = useUIPreferences();
  const navigate = useNavigate();

  // Stable "now" for the lifetime of the page (deterministic memo deps).
  const [now] = useState(() => new Date());
  const currentMonthKey = toMonthKey(now.getFullYear(), now.getMonth());

  const elapsed = monthElapsedFraction(now);
  const accountIds = filters.accountIds;

  // Data bounds (respecting the account filter) — for "All time" and the staleness notice.
  const { earliest, latest } = useMemo(() => {
    const accounts = accountIds.length ? new Set(accountIds) : null;
    let min: string | null = null;
    let max: string | null = null;
    for (const t of state.transactions) {
      if (accounts && !accounts.has(t.accountId)) continue;
      if (!min || t.date < min) min = t.date;
      if (!max || t.date > max) max = t.date;
    }
    return { earliest: min ? parseISO(min) : null, latest: max ? parseISO(max) : null };
  }, [state.transactions, accountIds]);

  // The Budget page reviews the SHARED date filter, widened to whole months.
  const months = useMemo(() => {
    const { start, end } = budgetMonthsForFilter(filters.dateRange, earliest, now);
    return enumerateMonths(start, end);
  }, [filters.dateRange, earliest, now]);

  const setPeriod = (id: DatePresetId | 'all') => {
    const range = id === 'all' ? null : presetDateRange(id, now);
    setFilters({ ...filters, dateRange: { startDate: range?.start ?? null, endDate: range?.end ?? null } });
  };
  const stepMonth = (delta: number) => {
    const anchor = filters.dateRange.startDate ?? now;
    const { start, end } = shiftWholeMonth(anchor, delta);
    setFilters({ ...filters, dateRange: { startDate: start, endDate: end } });
  };
  const activePeriod: DatePresetId | 'all' | null =
    !filters.dateRange.startDate && !filters.dateRange.endDate
      ? 'all'
      : matchDatePreset(filters.dateRange.startDate, filters.dateRange.endDate, now);
  const singleWholeMonth = isSingleWholeMonth(filters.dateRange.startDate, filters.dateRange.endDate);

  const index = useMemo(() => buildSpendIndex(state.transactions, accountIds), [state.transactions, accountIds]);

  const budgetStatuses = useMemo(
    () => calculateAllRangeBudgetStatuses(state.budgets, months, index, currentMonthKey, elapsed),
    [state.budgets, months, index, currentMonthKey, elapsed],
  );
  const overall = useMemo(() => calculateOverallAdherence(budgetStatuses), [budgetStatuses]);
  const categoriesMap = useMemo(() => new Map(state.categories.map(c => [c.id, c])), [state.categories]);
  const budgetsByCategory = useMemo(
    () => new Map(state.budgets.map(b => [b.categoryId, b.monthlyAmount])),
    [state.budgets],
  );

  // Suggestions use the last few *complete* months, independent of the review range.
  const suggestionMonths = useMemo(
    () => enumerateMonths(monthsBack(now, SUGGESTION_LOOKBACK_MONTHS), monthsBack(now, 1)),
    [now],
  );

  const unbudgetedSpending = useMemo(() => {
    return state.categories
      .filter(c => !budgetsByCategory.has(c.id))
      .map(category => ({
        category,
        spent: months.reduce((sum, { year, month }) => sum + netSpentInMonth(index, category.id, toMonthKey(year, month)), 0),
        suggestion: suggestMonthlyBudget(index, category.id, suggestionMonths),
      }))
      // With budgets set, only list categories actually spent on in this period; on the
      // empty state, also list ones with recent history so there's something to set.
      .filter(item => item.spent > 0 || (state.budgets.length === 0 && item.suggestion > 0))
      .sort((a, b) => b.spent - a.spent || b.suggestion - a.suggestion);
  }, [state.categories, state.budgets.length, budgetsByCategory, months, index, suggestionMonths]);

  // Recent-average suggestion for categories that already have a budget (to recalibrate).
  const budgetSuggestions = useMemo(
    () => new Map(state.budgets.map(b => [b.categoryId, suggestMonthlyBudget(index, b.categoryId, suggestionMonths)])),
    [state.budgets, index, suggestionMonths],
  );

  // Spending that no budget can see because it has no category.
  const uncategorised = useMemo(() => {
    const keys = new Set(months.map(m => toMonthKey(m.year, m.month)));
    const accounts = accountIds.length ? new Set(accountIds) : null;
    let count = 0;
    let total = 0;
    for (const t of state.transactions) {
      if (t.categoryId || t.amount >= 0) continue;
      if (accounts && !accounts.has(t.accountId)) continue;
      const key = transactionMonthKey(t.date);
      if (!key || !keys.has(key)) continue;
      count++;
      total += -t.amount;
    }
    return { count, total };
  }, [state.transactions, months, accountIds]);

  const isSingleMonth = months.length === 1;
  const isCurrentMonthOnly = isSingleMonth && toMonthKey(months[0].year, months[0].month) === currentMonthKey;
  const includesCurrentMonth = months.some(m => toMonthKey(m.year, m.month) === currentMonthKey);
  // Is the data behind? (e.g. it's 10 Dec but the last import ended 30 Nov)
  const staleDays = latest ? Math.floor((now.getTime() - latest.getTime()) / 86_400_000) : null;
  const dataIsStale = includesCurrentMonth && staleDays !== null && staleDays > STALE_DATA_DAYS;
  const hasCurrentMonthData = latest !== null && toMonthKey(latest.getFullYear(), latest.getMonth()) === currentMonthKey;

  // Current-month totals (when the range includes it).
  const thisMonth = useMemo(() => {
    const spent = budgetStatuses.reduce((s, b) => s + (b.currentMonth?.spent ?? 0), 0);
    const budgeted = budgetStatuses.reduce((s, b) => s + b.monthlyBudget, 0);
    const overCount = budgetStatuses.filter(b => b.currentMonth?.status === 'over').length;
    return { spent, budgeted, overCount, pace: monthPace(spent, budgeted, now) };
  }, [budgetStatuses, now]);

  const chartData = useMemo(
    () =>
      budgetStatuses
        .map(s => {
          const cat = categoriesMap.get(s.categoryId);
          return {
            name: cat?.name ?? 'Unknown',
            budget: s.monthlyBudget,
            spent: isSingleMonth ? s.totalSpent : s.averageMonthlySpent,
            color: cat?.color ?? '#64748b',
          };
        })
        .sort((a, b) => b.spent - a.spent),
    [budgetStatuses, categoriesMap, isSingleMonth],
  );

  const [unbudgetedOpen, setUnbudgetedOpen] = useState(false);
  const showSnapNote = isDateFilterSnapped(filters.dateRange);

  const saveBudget = (categoryId: string, monthlyAmount: number) =>
    dispatch({ type: 'SET_BUDGET', budget: { categoryId, monthlyAmount } });
  const removeBudget = (categoryId: string) => dispatch({ type: 'DELETE_BUDGET', categoryId });

  const reviewUncategorised = () => {
    setFilters({ ...DEFAULT_FILTERS, accountIds: filters.accountIds, categoryIds: [UNCATEGORIZED_FILTER_ID] });
    navigate('/transactions');
  };

  const renderUnbudgetedRow = ({ category, spent, suggestion }: { category: Category; spent: number; suggestion: number }) => (
    <div key={category.id} className="flex items-center justify-between gap-2 text-sm py-1">
      <div className="flex items-center gap-2 min-w-0">
        <CategoryDot color={category.color} />
        <span className="truncate">{category.name}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {spent > 0 && <span className="font-mono text-muted-foreground">{formatCurrency(spent)}</span>}
        <BudgetAmountEditor
          categoryName={category.name}
          amount={undefined}
          suggestion={suggestion || undefined}
          onSave={amount => saveBudget(category.id, amount)}
          trigger={
            <Button variant="outline" size="sm" className="h-7">
              <Plus className="h-3.5 w-3.5 mr-1" />
              Set budget
            </Button>
          }
        />
      </div>
    </div>
  );

  if (state.budgets.length === 0) {
    return (
      <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">Budget</h1>
          <p className="text-muted-foreground mt-1 text-sm md:text-base">Track your spending against monthly budgets</p>
        </div>
        <Card>
          <CardContent className="py-10 text-center">
            <Wallet className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold mb-2">No budgets set up yet</h3>
            <p className="text-muted-foreground text-sm max-w-md mx-auto">
              Set a monthly budget for the categories you want to keep an eye on.
              {unbudgetedSpending.length > 0 && ' Suggestions are based on your average over the last 3 months.'}
            </p>
          </CardContent>
        </Card>
        {unbudgetedSpending.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Your spending categories</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">{unbudgetedSpending.map(renderUnbudgetedRow)}</CardContent>
          </Card>
        ) : (
          <p className="text-sm text-muted-foreground text-center">
            Create categories (Categories &amp; Rules) and categorise some spending to get budget suggestions.
          </p>
        )}
      </div>
    );
  }

  const renderCategoryRow = (status: RangeBudgetStatus) => {
    const cat = categoriesMap.get(status.categoryId);
    if (!cat) return null;
    const cur = status.currentMonth;
    const pace = isCurrentMonthOnly && cur ? monthPace(cur.spent, status.monthlyBudget, now) : null;
    const displaySpent = isSingleMonth ? status.totalSpent : status.averageMonthlySpent;
    const level = isSingleMonth ? status.months[0].status : status.averageStatus;
    const percent = isSingleMonth ? status.months[0].percentUsed : status.averagePercentUsed;

    const header = (
      <div className="space-y-1.5 text-left">
        <div className="flex items-center justify-between gap-2 text-sm">
          <div className="flex items-center gap-2 min-w-0">
            <CategoryDot color={cat.color} />
            <span className="font-medium truncate">{cat.name}</span>
            {!isSingleMonth && (
              <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180 shrink-0" />
            )}
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <span className="font-mono text-xs">
              {formatCurrency(displaySpent)} / {formatCurrency(status.monthlyBudget)}
              {!isSingleMonth && <span className="text-muted-foreground">/mo avg</span>}
            </span>
            <StatusLabel level={level} />
          </div>
        </div>
        <BudgetBar
          percent={percent}
          level={level}
          paceFraction={pace ? elapsed : undefined}
          label={`${cat.name} budget ${Math.round(percent)}% used`}
        />
        {pace && cur && (
          <p className="text-xs text-muted-foreground">
            {cur.spent > status.monthlyBudget
              ? `${formatCurrency(cur.spent - status.monthlyBudget)} over budget`
              : `${formatCurrency(status.monthlyBudget - cur.spent)} left · ${formatCurrency(pace.dailyAllowance)}/day`}
            {pace.aheadOfPace && cur.spent <= status.monthlyBudget && ` · on pace for ${formatCurrency0(pace.projected)}`}
          </p>
        )}
        {!pace && displaySpent > status.monthlyBudget && (
          <p className="text-xs text-destructive">
            {formatCurrency(displaySpent - status.monthlyBudget)} over{!isSingleMonth && ' per month on average'} ({Math.round(percent)}%)
          </p>
        )}
        {!isSingleMonth && cur && hasCurrentMonthData && (
          <p className="text-xs text-muted-foreground">
            This month so far: {formatCurrency(cur.spent)} ({Math.round(cur.percentUsed)}%)
          </p>
        )}
      </div>
    );

    const editor = (
      <BudgetAmountEditor
        categoryName={cat.name}
        amount={status.monthlyBudget}
        suggestion={budgetSuggestions.get(cat.id) || undefined}
        onSave={amount => saveBudget(cat.id, amount)}
        onRemove={() => removeBudget(cat.id)}
        trigger={
          <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={`Edit ${cat.name} budget`}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        }
      />
    );

    if (isSingleMonth) {
      return (
        <div key={status.categoryId} className="rounded-lg border p-3 flex gap-2 items-start">
          <div className="flex-1 min-w-0">{header}</div>
          {editor}
        </div>
      );
    }

    return (
      <Collapsible key={status.categoryId} className="rounded-lg border p-3">
        <div className="flex gap-2 items-start">
          <CollapsibleTrigger className="w-full group flex-1 min-w-0">{header}</CollapsibleTrigger>
          {editor}
        </div>
        <CollapsibleContent className="pt-3 mt-3 border-t space-y-1.5">
          {status.months.map(m => (
            <div key={m.monthKey} className="flex items-center gap-3 text-xs">
              <span className="w-16 flex-shrink-0 text-muted-foreground">
                {MONTH_ABBR[m.month]} {String(m.year).slice(2)}
              </span>
              <Progress
                value={Math.min(m.percentUsed, 100)}
                aria-label={`${cat.name} ${MONTH_ABBR[m.month]} ${m.year} ${Math.round(m.percentUsed)}% used`}
                className={cn('h-2 flex-1', budgetProgressColorClass(m.status))}
              />
              <span className="w-28 flex-shrink-0 text-right font-mono">
                {formatCurrency0(m.spent)} / {formatCurrency0(m.budgeted)}
              </span>
              <span className="w-16 flex-shrink-0 text-muted-foreground">
                {m.isPartial ? 'in progress' : m.isFuture ? 'upcoming' : ''}
              </span>
            </div>
          ))}
        </CollapsibleContent>
      </Collapsible>
    );
  };

  // Headline tiles: the current-month view answers "how am I doing now?";
  // multi-month tiles are per-month figures so they line up with the rows below.
  const renderTiles = () => {
    if (isCurrentMonthOnly) {
      const remaining = thisMonth.budgeted - thisMonth.spent;
      return (
        <>
          <Tile label="Budgeted this month" value={formatCurrency(thisMonth.budgeted)} />
          <Tile label="Spent so far" value={formatCurrency(thisMonth.spent)} hint={`${Math.round(elapsed * 100)}% of the month gone`} />
          <Tile
            label={remaining >= 0 ? 'Left to spend' : 'Over budget by'}
            value={formatCurrency(Math.abs(remaining))}
            valueClass={remaining >= 0 ? 'text-success' : 'text-destructive'}
            hint={remaining > 0 ? `${formatCurrency(thisMonth.pace.dailyAllowance)}/day for ${daysLeftInMonth(now)} days` : undefined}
          />
          <Tile
            label="Projected month end"
            value={formatCurrency0(thisMonth.pace.projected)}
            valueClass={thisMonth.pace.projected > thisMonth.budgeted ? 'text-warning' : undefined}
            hint={
              thisMonth.overCount > 0
                ? `${thisMonth.overCount} categor${thisMonth.overCount === 1 ? 'y' : 'ies'} already over`
                : 'if you keep spending at this rate'
            }
          />
        </>
      );
    }
    if (isSingleMonth) {
      const overInMonth = budgetStatuses.filter(s => s.months[0].status === 'over').length;
      return (
        <>
          <Tile label="Budgeted" value={formatCurrency(overall.totalBudgeted)} />
          <Tile label="Spent" value={formatCurrency(overall.totalSpent)} />
          <Tile
            label={overall.totalRemaining >= 0 ? 'Under budget by' : 'Over budget by'}
            value={formatCurrency(Math.abs(overall.totalRemaining))}
            valueClass={overall.totalRemaining >= 0 ? 'text-success' : 'text-destructive'}
          />
          <Tile label="Categories over" value={overInMonth} valueClass={overInMonth > 0 ? 'text-destructive' : 'text-success'} />
        </>
      );
    }
    const monthlyBudget = budgetStatuses.reduce((s, b) => s + b.monthlyBudget, 0);
    const avgSpent = budgetStatuses.reduce((s, b) => s + b.averageMonthlySpent, 0);
    const completeMonths = budgetStatuses[0]?.completeMonthCount ?? 0;
    return (
      <>
        <Tile label="Monthly budget" value={formatCurrency(monthlyBudget)} />
        <Tile
          label="Average month spent"
          value={formatCurrency(avgSpent)}
          valueClass={avgSpent > monthlyBudget ? 'text-destructive' : undefined}
          hint={completeMonths > 0 ? `over ${completeMonths} complete month${completeMonths !== 1 ? 's' : ''}` : 'no complete months yet'}
        />
        {includesCurrentMonth ? (
          <Tile
            label="This month so far"
            value={formatCurrency(thisMonth.spent)}
            valueClass={thisMonth.spent > thisMonth.budgeted ? 'text-destructive' : undefined}
            hint={`of ${formatCurrency0(thisMonth.budgeted)} · ${Math.round(elapsed * 100)}% of month gone`}
          />
        ) : (
          <Tile label={`Total spent (${months.length} mo)`} value={formatCurrency(overall.totalSpent)} />
        )}
        <Tile
          label="Over budget on average"
          value={
            <span className="flex items-center gap-2">
              {overall.overCount > 0 && <AlertTriangle className="h-5 w-5" />}
              {overall.overCount} categor{overall.overCount === 1 ? 'y' : 'ies'}
            </span>
          }
          valueClass={overall.overCount > 0 ? 'text-destructive' : 'text-success'}
        />
      </>
    );
  };

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">Budget</h1>
          <p className="text-muted-foreground mt-1 text-sm md:text-base">Track your spending against monthly budgets</p>
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Budget period">
            {singleWholeMonth && (
              <div className="flex items-center rounded-md border">
                <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => stepMonth(-1)} aria-label="Previous month">
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="px-2 text-sm font-medium min-w-[7.5rem] text-center">
                  {format(filters.dateRange.startDate!, 'MMMM yyyy')}
                </span>
                <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => stepMonth(1)} aria-label="Next month">
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            )}
            {QUICK_PERIODS.map(p => (
              <Button
                key={p.id}
                size="sm"
                variant={activePeriod === p.id ? 'default' : 'outline'}
                onClick={() => setPeriod(p.id)}
                aria-pressed={activePeriod === p.id}
              >
                {p.label}
              </Button>
            ))}
          </div>
        </div>

        <TransactionFiltersComponent
          filters={filters}
          onFiltersChange={setFilters}
          sections={{ types: false, categories: false }}
          note="These are the same filters as Dashboard and Transactions — changing them here changes them everywhere. Budgets work in whole months, so a date range is widened to the months it touches."
        />

        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">
              {rangeLabel(months)} · {months.length} month{months.length !== 1 ? 's' : ''}
            </span>
            {includesCurrentMonth && !isSingleMonth && (
              <span className="text-xs flex items-center gap-1">
                <Info className="h-3.5 w-3.5" />
                Averages use complete months only; this month is shown separately.
              </span>
            )}
          </div>
          {showSnapNote && (
            <p className="text-xs text-muted-foreground">
              Your date filter ({formatFilterRange(filters.dateRange)}) is shown as whole months.
            </p>
          )}
        </div>

        {dataIsStale && latest && (
          <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/5 px-4 py-3 text-sm" role="status">
            <CalendarClock className="h-4 w-4 text-warning mt-0.5 shrink-0" />
            <span>
              Your latest transaction is from <strong>{format(latest, 'd MMM yyyy')}</strong>
              {hasCurrentMonthData ? '' : ` — nothing has been imported for ${format(now, 'MMMM')} yet`}. This month's
              figures will be low until you import recent statements.
            </span>
          </div>
        )}
      </div>

      {months.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground text-sm">
            The selected start month is after the end month. Adjust the range to continue.
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{renderTiles()}</div>

          {uncategorised.count > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/5 px-4 py-3 text-sm">
              <span className="flex items-center gap-2">
                <Tags className="h-4 w-4 text-warning shrink-0" />
                {formatCurrency(uncategorised.total)} across {uncategorised.count} uncategorised expense
                {uncategorised.count !== 1 ? 's' : ''} isn't counted against any budget.
              </span>
              <Button size="sm" variant="outline" onClick={reviewUncategorised}>
                Categorise
              </Button>
            </div>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Category Budgets</CardTitle>
              <CardDescription>
                {isCurrentMonthOnly
                  ? 'The marker on each bar shows where an even pace would be today.'
                  : isSingleMonth
                    ? `Spending in ${rangeLabel(months)}`
                    : 'Average month vs budget — expand for the month-by-month view'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {[...budgetStatuses]
                .sort((a, b) =>
                  isSingleMonth
                    ? b.months[0].percentUsed - a.months[0].percentUsed
                    : b.averagePercentUsed - a.averagePercentUsed,
                )
                .map(renderCategoryRow)}
            </CardContent>
          </Card>

          {chartData.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{isSingleMonth ? 'Budget vs Actual' : 'Average Month vs Budget'}</CardTitle>
                {!isSingleMonth && <CardDescription>Average monthly spend across complete months in the range</CardDescription>}
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={chartData} barGap={2}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: 'hsl(var(--foreground))', fontSize: 12 }}
                      tickFormatter={(v: string) => (v.length > 10 ? `${v.slice(0, 9)}…` : v)}
                      angle={-45}
                      textAnchor="end"
                      height={80}
                      interval={0}
                    />
                    <YAxis tick={{ fill: 'hsl(var(--foreground))' }} tickFormatter={value => formatCurrency0(value)} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--popover))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '0.5rem',
                      }}
                      formatter={(value: number, name: string) => [formatCurrency(value), name]}
                    />
                    <Bar dataKey="budget" name="Budget" fill="hsl(var(--muted-foreground))" fillOpacity={0.3} />
                    <Bar dataKey="spent" name={isSingleMonth ? 'Spent' : 'Avg spent'}>
                      {chartData.map((entry, i) => (
                        <Cell key={i} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <div className="flex items-center justify-center gap-4 mt-2 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm bg-muted-foreground/30" />
                    Budget
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm bg-foreground/70" />
                    {isSingleMonth ? 'Spent' : 'Avg spent'} — coloured by category
                  </span>
                </div>
              </CardContent>
            </Card>
          )}

          {unbudgetedSpending.length > 0 && (
            <Collapsible open={unbudgetedOpen} onOpenChange={setUnbudgetedOpen}>
              <Card>
                <CollapsibleTrigger asChild>
                  <CardHeader className="cursor-pointer hover:bg-muted/50 transition-colors">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base">Unbudgeted Spending</CardTitle>
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">
                          {unbudgetedSpending.length} categor{unbudgetedSpending.length === 1 ? 'y' : 'ies'}
                        </span>
                        <ChevronDown className={cn('h-4 w-4 transition-transform', unbudgetedOpen && 'rotate-180')} />
                      </div>
                    </div>
                  </CardHeader>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <CardContent className="space-y-1 pt-0">{unbudgetedSpending.map(renderUnbudgetedRow)}</CardContent>
                </CollapsibleContent>
              </Card>
            </Collapsible>
          )}
        </>
      )}
    </div>
  );
}
