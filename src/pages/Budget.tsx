import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useFinance } from '@/contexts/FinanceContext';
import { useUIPreferences } from '@/contexts/UIPreferencesContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { CategoryDot } from '@/components/CategorySelect';
import { BudgetAmountEditor } from '@/components/BudgetAmountEditor';
import { cn } from '@/lib/utils';
import { budgetProgressColorClass, budgetTextColorClass, budgetStatusMeta } from '@/lib/budgetStatus';
import { formatCurrency, formatCurrency0 } from '@/lib/format';
import { ChevronDown, Wallet, AlertTriangle, Info, Pencil, Plus, Tags } from 'lucide-react';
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
import {
  RangePreset,
  PRESET_LABELS,
  presetRange,
  rangeLabel,
  deriveSeedFromFilter,
  isDateFilterSnapped,
  formatFilterRange,
  monthsBack,
} from '@/utils/budgetRange';
import { DEFAULT_FILTERS, UNCATEGORIZED_FILTER_ID } from '@/utils/transactionFilters';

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
  return (
    <div className="relative">
      <Progress value={Math.min(percent, 100)} aria-label={label} className={cn('h-3', budgetProgressColorClass(level))} />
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
  const { filters, setFilters, budgetRange, setBudgetRange } = useUIPreferences();
  const navigate = useNavigate();

  // Stable "now" for the lifetime of the page (deterministic memo deps).
  const [now] = useState(() => new Date());
  const currentMonthKey = toMonthKey(now.getFullYear(), now.getMonth());

  // Until you pick a range here, the page follows the shared date filter
  // (snapped to whole months), defaulting to This month.
  const seed = useMemo(() => deriveSeedFromFilter(filters.dateRange, now), [filters.dateRange, now]);
  const range = budgetRange ?? seed;
  const preset = range.preset as RangePreset;
  const setRange = (next: Partial<typeof range>) => setBudgetRange({ ...range, ...next });

  const months = useMemo(() => {
    const { start, end } = presetRange(preset, now, range.customStart, range.customEnd);
    return enumerateMonths(start, end);
  }, [preset, now, range.customStart, range.customEnd]);

  const accountIds = filters.accountIds;
  const index = useMemo(() => buildSpendIndex(state.transactions, accountIds), [state.transactions, accountIds]);

  const budgetStatuses = useMemo(
    () => calculateAllRangeBudgetStatuses(state.budgets, months, index, currentMonthKey),
    [state.budgets, months, index, currentMonthKey],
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
      .filter(item => item.spent > 0 || item.suggestion > 0)
      .sort((a, b) => b.spent - a.spent || b.suggestion - a.suggestion);
  }, [state.categories, budgetsByCategory, months, index, suggestionMonths]);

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
  const elapsed = monthElapsedFraction(now);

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
  const activeAccounts =
    accountIds.length > 0 ? state.accounts.filter(a => accountIds.includes(a.id)).map(a => a.name) : [];
  const showSnapNote = !budgetRange && isDateFilterSnapped(filters.dateRange);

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
        {!isSingleMonth && cur && (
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
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold">Budget</h1>
            <p className="text-muted-foreground mt-1 text-sm md:text-base">Track your spending against monthly budgets</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={preset} onValueChange={v => setRange({ preset: v })}>
              <SelectTrigger className="w-[170px]" aria-label="Budget date range">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(PRESET_LABELS) as RangePreset[]).map(key => (
                  <SelectItem key={key} value={key}>
                    {PRESET_LABELS[key]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {preset === 'custom' && (
              <div className="flex items-center gap-2">
                <Input
                  type="month"
                  aria-label="Start month"
                  value={range.customStart}
                  max={range.customEnd}
                  onChange={e => setRange({ customStart: e.target.value })}
                  className="w-[150px]"
                />
                <span className="text-muted-foreground text-sm">to</span>
                <Input
                  type="month"
                  aria-label="End month"
                  value={range.customEnd}
                  min={range.customStart}
                  onChange={e => setRange({ customEnd: e.target.value })}
                  className="w-[150px]"
                />
              </div>
            )}
            {budgetRange && (
              <Button variant="ghost" size="sm" onClick={() => setBudgetRange(null)} title="Follow the shared date filter again">
                Reset
              </Button>
            )}
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span>
              {rangeLabel(months)} · {months.length} month{months.length !== 1 ? 's' : ''}
            </span>
            {includesCurrentMonth && !isSingleMonth && (
              <span className="text-xs flex items-center gap-1">
                <Info className="h-3.5 w-3.5" />
                Averages use complete months only; this month is shown separately.
              </span>
            )}
            {activeAccounts.length > 0 && (
              <Badge variant="outline" className="text-xs">
                Accounts: {activeAccounts.length <= 2 ? activeAccounts.join(', ') : `${activeAccounts.length} selected`}
              </Badge>
            )}
          </div>
          {showSnapNote && (
            <p className="text-xs text-muted-foreground">
              Following your date filter ({formatFilterRange(filters.dateRange)}), widened to whole months.
            </p>
          )}
          {activeAccounts.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Showing selected accounts only — change this in the Transactions or Dashboard filters.
            </p>
          )}
        </div>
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
