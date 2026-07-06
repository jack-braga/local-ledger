import { useMemo, useState, useEffect } from 'react';
import { format } from 'date-fns';
import { useFinance } from '@/contexts/FinanceContext';
import { useUIPreferences } from '@/contexts/UIPreferencesContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { budgetProgressColorClass, budgetTextColorClass, budgetStatusMeta } from '@/lib/budgetStatus';
import { formatCurrency, formatCurrency0 } from '@/lib/format';
import { ChevronDown, TrendingDown, TrendingUp, Wallet, AlertTriangle, Info } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import {
  buildSpendIndex,
  enumerateMonths,
  calculateAllRangeBudgetStatuses,
  calculateOverallAdherence,
  netSpentInMonth,
  toMonthKey,
  MONTH_NAMES,
  MONTH_ABBR,
  MonthRef,
} from '@/utils/budgetCalculations';

type RangePreset = 'thisMonth' | '3m' | '6m' | '12m' | 'thisYear' | 'custom';

const PRESET_LABELS: Record<RangePreset, string> = {
  thisMonth: 'This month',
  '3m': 'Last 3 months',
  '6m': 'Last 6 months',
  '12m': 'Last 12 months',
  thisYear: 'This year',
  custom: 'Custom',
};

function monthInputValue(ref: MonthRef): string {
  return `${ref.year}-${String(ref.month + 1).padStart(2, '0')}`;
}

function parseMonthInput(value: string): MonthRef | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]) - 1 };
}

function monthsBack(now: Date, n: number): MonthRef {
  let year = now.getFullYear();
  let month = now.getMonth() - n;
  while (month < 0) {
    month += 12;
    year -= 1;
  }
  return { year, month };
}

function presetRange(
  preset: RangePreset,
  now: Date,
  customStart: string,
  customEnd: string,
): { start: MonthRef; end: MonthRef } {
  const thisMonth: MonthRef = { year: now.getFullYear(), month: now.getMonth() };
  switch (preset) {
    case 'thisMonth':
      return { start: thisMonth, end: thisMonth };
    case '3m':
      return { start: monthsBack(now, 2), end: thisMonth };
    case '6m':
      return { start: monthsBack(now, 5), end: thisMonth };
    case '12m':
      return { start: monthsBack(now, 11), end: thisMonth };
    case 'thisYear':
      return { start: { year: now.getFullYear(), month: 0 }, end: thisMonth };
    case 'custom':
      return {
        start: parseMonthInput(customStart) ?? thisMonth,
        end: parseMonthInput(customEnd) ?? thisMonth,
      };
  }
}

function rangeLabel(months: MonthRef[]): string {
  if (months.length === 0) return 'No months selected';
  const first = months[0];
  const last = months[months.length - 1];
  if (months.length === 1) return `${MONTH_NAMES[first.month]} ${first.year}`;
  return `${MONTH_ABBR[first.month]} ${first.year} – ${MONTH_ABBR[last.month]} ${last.year}`;
}

function subMonths(ref: MonthRef, n: number): MonthRef {
  let year = ref.year;
  let month = ref.month - n;
  while (month < 0) {
    month += 12;
    year -= 1;
  }
  return { year, month };
}

/** Seed the Budget range from the shared date filter (whole-month snapped), handling one-sided filters. */
function deriveSeedFromFilter(
  dateRange: { startDate: Date | null; endDate: Date | null },
  now: Date,
): { preset: RangePreset; customStart: string; customEnd: string } {
  const { startDate, endDate } = dateRange;
  const currentMonth: MonthRef = { year: now.getFullYear(), month: now.getMonth() };
  const toRef = (d: Date): MonthRef => ({ year: d.getFullYear(), month: d.getMonth() });

  if (startDate || endDate) {
    let startRef: MonthRef;
    let endRef: MonthRef;
    if (startDate && endDate) {
      startRef = toRef(startDate);
      endRef = toRef(endDate);
    } else if (startDate) {
      startRef = toRef(startDate);
      endRef = currentMonth;
    } else {
      endRef = toRef(endDate!);
      startRef = subMonths(endRef, 5);
    }
    return { preset: 'custom', customStart: monthInputValue(startRef), customEnd: monthInputValue(endRef) };
  }
  return {
    preset: '6m',
    customStart: monthInputValue(subMonths(currentMonth, 5)),
    customEnd: monthInputValue(currentMonth),
  };
}

/** True when the shared date filter isn't aligned to whole months (so Budget widened/snapped it). */
function isDateFilterSnapped(dateRange: { startDate: Date | null; endDate: Date | null }): boolean {
  const { startDate, endDate } = dateRange;
  if (!startDate && !endDate) return false;
  if ((!!startDate) !== (!!endDate)) return true; // one-sided → widened to whole months
  const startSnapped = startDate ? startDate.getDate() !== 1 : false;
  const endSnapped = endDate
    ? endDate.getDate() !== new Date(endDate.getFullYear(), endDate.getMonth() + 1, 0).getDate()
    : false;
  return startSnapped || endSnapped;
}

function formatFilterRange(dateRange: { startDate: Date | null; endDate: Date | null }): string {
  const { startDate, endDate } = dateRange;
  const fmt = (d: Date) => format(d, 'd MMM yyyy');
  if (startDate && endDate) return `${fmt(startDate)} – ${fmt(endDate)}`;
  if (startDate) return `from ${fmt(startDate)}`;
  if (endDate) return `up to ${fmt(endDate)}`;
  return '';
}

export default function Budget() {
  const { state } = useFinance();
  const { filters, budgetRange, setBudgetRange } = useUIPreferences();

  // Stable "now" for the lifetime of the page (deterministic memo deps).
  const [now] = useState(() => new Date());
  const currentMonthKey = toMonthKey(now.getFullYear(), now.getMonth());

  // First-visit seed: derive the range from the shared date filter, snapped to
  // whole months. On later visits the persisted range wins, so the Budget page
  // keeps your last range instead of resetting.
  const seed = useMemo(() => deriveSeedFromFilter(filters.dateRange, now), [filters.dateRange, now]);
  const [preset, setPreset] = useState<RangePreset>(() => (budgetRange?.preset as RangePreset) ?? seed.preset);
  const [customStart, setCustomStart] = useState(() => budgetRange?.customStart ?? seed.customStart);
  const [customEnd, setCustomEnd] = useState(() => budgetRange?.customEnd ?? seed.customEnd);

  // Persist the range so it survives navigation (like the other cross-page filters).
  useEffect(() => {
    setBudgetRange({ preset, customStart, customEnd });
  }, [preset, customStart, customEnd, setBudgetRange]);

  const months = useMemo(() => {
    const { start, end } = presetRange(preset, now, customStart, customEnd);
    return enumerateMonths(start, end);
  }, [preset, now, customStart, customEnd]);

  const accountIds = filters.accountIds;
  const index = useMemo(
    () => buildSpendIndex(state.transactions, accountIds),
    [state.transactions, accountIds],
  );

  const budgetStatuses = useMemo(
    () => calculateAllRangeBudgetStatuses(state.budgets, months, index, currentMonthKey),
    [state.budgets, months, index, currentMonthKey],
  );

  const overall = useMemo(() => calculateOverallAdherence(budgetStatuses), [budgetStatuses]);

  const categoriesMap = useMemo(
    () => new Map(state.categories.map(c => [c.id, c])),
    [state.categories],
  );

  const budgetedCategoryIds = useMemo(
    () => new Set(state.budgets.map(b => b.categoryId)),
    [state.budgets],
  );

  const unbudgetedSpending = useMemo(() => {
    return state.categories
      .filter(c => !budgetedCategoryIds.has(c.id))
      .map(category => ({
        category,
        spent: months.reduce(
          (sum, { year, month }) => sum + netSpentInMonth(index, category.id, toMonthKey(year, month)),
          0,
        ),
      }))
      .filter(item => item.spent > 0)
      .sort((a, b) => b.spent - a.spent);
  }, [state.categories, budgetedCategoryIds, months, index]);

  const chartData = useMemo(
    () =>
      budgetStatuses
        .map(s => {
          const cat = categoriesMap.get(s.categoryId);
          return {
            name: cat?.name ?? 'Unknown',
            budget: s.monthlyBudget,
            spent: s.averageMonthlySpent,
            color: cat?.color ?? '#64748b',
          };
        })
        .sort((a, b) => b.spent - a.spent),
    [budgetStatuses, categoriesMap],
  );

  const [unbudgetedOpen, setUnbudgetedOpen] = useState(false);

  const hasBudgets = state.budgets.length > 0;
  const includesCurrentMonth = months.some(m => toMonthKey(m.year, m.month) === currentMonthKey);
  const isSingleMonth = months.length === 1;
  const activeAccounts = accountIds.length > 0
    ? state.accounts.filter(a => accountIds.includes(a.id)).map(a => a.name)
    : [];
  // Show the snapping note only while the range still matches the filter-derived seed
  // (i.e. the user hasn't manually overridden it) and the filter isn't month-aligned.
  const rangeMatchesFilterSeed =
    preset === 'custom' && customStart === seed.customStart && customEnd === seed.customEnd;
  const showSnapNote = rangeMatchesFilterSeed && isDateFilterSnapped(filters.dateRange);

  if (!hasBudgets) {
    return (
      <div className="p-4 md:p-8 max-w-7xl mx-auto">
        <div className="mb-8">
          <h1 className="text-2xl md:text-3xl font-bold">Budget</h1>
          <p className="text-muted-foreground mt-1 text-sm md:text-base">Track your spending against monthly budgets</p>
        </div>
        <Card>
          <CardContent className="py-12 text-center">
            <Wallet className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold mb-2">No budgets set up yet</h3>
            <p className="text-muted-foreground text-sm max-w-md mx-auto">
              Set monthly budgets on your categories to start tracking your spending.
              Go to Categories &amp; Rules and edit a category to add a budget amount.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header with range selector */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold">Budget</h1>
            <p className="text-muted-foreground mt-1 text-sm md:text-base">
              Track your spending against monthly budgets
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={preset} onValueChange={(v) => setPreset(v as RangePreset)}>
              <SelectTrigger className="w-[170px]" aria-label="Budget date range">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(PRESET_LABELS) as RangePreset[]).map(key => (
                  <SelectItem key={key} value={key}>{PRESET_LABELS[key]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {preset === 'custom' && (
              <div className="flex items-center gap-2">
                <Input
                  type="month"
                  aria-label="Start month"
                  value={customStart}
                  max={customEnd}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="w-[150px]"
                />
                <span className="text-muted-foreground text-sm">to</span>
                <Input
                  type="month"
                  aria-label="End month"
                  value={customEnd}
                  min={customStart}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="w-[150px]"
                />
              </div>
            )}
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span>{rangeLabel(months)} · {months.length} month{months.length !== 1 ? 's' : ''}</span>
            {includesCurrentMonth && !isSingleMonth && (
              <span className="text-xs">Averages exclude the in-progress current month; totals include it.</span>
            )}
            {activeAccounts.length > 0 && (
              <Badge variant="outline" className="text-xs">
                Accounts: {activeAccounts.length <= 2 ? activeAccounts.join(', ') : `${activeAccounts.length} selected`}
              </Badge>
            )}
          </div>
          {showSnapNote && (
            <p className="text-xs text-muted-foreground">
              Whole-month periods — your date filter ({formatFilterRange(filters.dateRange)}) is shown as {rangeLabel(months)}.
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
          {/* Overview cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">
                  Total Budgeted{!isSingleMonth ? ` (${months.length} mo)` : ''}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-xl md:text-2xl font-bold font-mono">
                  {formatCurrency(overall.totalBudgeted)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Total Spent</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-xl md:text-2xl font-bold font-mono text-destructive">
                  {formatCurrency(overall.totalSpent)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Remaining</CardDescription>
              </CardHeader>
              <CardContent>
                <p className={cn(
                  'text-xl md:text-2xl font-bold font-mono',
                  overall.totalRemaining >= 0 ? 'text-success' : 'text-destructive',
                )}>
                  {formatCurrency(overall.totalRemaining)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">
                  {overall.overCount > 0 ? 'Over budget' : 'Budget health'}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {overall.overCount > 0 ? (
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-5 w-5 text-destructive" />
                    <p className="text-xl md:text-2xl font-bold text-destructive">
                      {overall.overCount} categor{overall.overCount === 1 ? 'y' : 'ies'}
                    </p>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    {overall.adherencePercent > 25 ? (
                      <TrendingUp className="h-5 w-5 text-success" />
                    ) : overall.adherencePercent > 0 ? (
                      <AlertTriangle className="h-5 w-5 text-warning" />
                    ) : (
                      <TrendingDown className="h-5 w-5 text-destructive" />
                    )}
                    <p className={cn(
                      'text-xl md:text-2xl font-bold',
                      overall.adherencePercent > 25 ? 'text-success'
                        : overall.adherencePercent > 0 ? 'text-warning' : 'text-destructive',
                    )}>
                      {Math.max(0, Math.round(overall.adherencePercent))}% left
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Average month vs budget chart */}
          {chartData.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-1.5">
                  {isSingleMonth ? 'Budget vs Actual' : 'Average Month vs Budget'}
                  {!isSingleMonth && (
                    <span title="Average month = total spent ÷ complete months (the in-progress current month is excluded).">
                      <Info className="h-3.5 w-3.5 text-muted-foreground" aria-label="About the average month" />
                    </span>
                  )}
                </CardTitle>
                {!isSingleMonth && (
                  <CardDescription>Average monthly spend across the selected range</CardDescription>
                )}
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
                    <YAxis
                      tick={{ fill: 'hsl(var(--foreground))' }}
                      tickFormatter={(value) => formatCurrency0(value)}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--popover))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '0.5rem',
                      }}
                      formatter={(value: number, name: string) => [formatCurrency(value), name]}
                    />
                    {/* Budget = uniform grey reference; Spent = category colour (see caption) */}
                    <Bar dataKey="budget" name="Budget" fill="hsl(var(--muted-foreground))" fillOpacity={0.3} />
                    <Bar dataKey="spent" name={isSingleMonth ? 'Spent' : 'Avg spent'}>
                      {chartData.map((entry, index) => (
                        <Cell key={index} fill={entry.color} />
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

          {/* Per-category progress with expandable per-month breakdown */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Category Budgets</CardTitle>
              <CardDescription>
                {isSingleMonth ? `Spending in ${rangeLabel(months)}` : 'Average month vs budget — expand for the month-by-month view'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {[...budgetStatuses]
                .sort((a, b) => b.averagePercentUsed - a.averagePercentUsed)
                .map(status => {
                  const cat = categoriesMap.get(status.categoryId);
                  if (!cat) return null;
                  const displaySpent = isSingleMonth ? status.totalSpent : status.averageMonthlySpent;
                  const header = (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className="h-3 w-3 rounded-full flex-shrink-0"
                            style={{ backgroundColor: cat.color || '#64748b' }}
                          />
                          <span className="font-medium truncate">{cat.name}</span>
                          {!isSingleMonth && (
                            <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span className="font-mono text-xs">
                            {formatCurrency(displaySpent)} / {formatCurrency(status.monthlyBudget)}
                            {!isSingleMonth && <span className="text-muted-foreground">/mo</span>}
                          </span>
                          {(() => {
                            const { label, Icon } = budgetStatusMeta(status.averageStatus);
                            return (
                              <span className={cn('flex items-center gap-1 text-xs font-medium', budgetTextColorClass(status.averageStatus))}>
                                <Icon className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">{label}</span>
                              </span>
                            );
                          })()}
                        </div>
                      </div>
                      <Progress
                        value={Math.min(status.averagePercentUsed, 100)}
                        aria-label={`${cat.name} budget ${Math.round(status.averagePercentUsed)}% used`}
                        className={cn('h-3', budgetProgressColorClass(status.averageStatus))}
                      />
                    </div>
                  );

                  // Single month has no per-month breakdown, so render a plain
                  // (non-interactive) row rather than a Collapsible button.
                  if (isSingleMonth) {
                    return (
                      <div key={status.categoryId} className="rounded-lg border p-3">
                        {header}
                      </div>
                    );
                  }

                  return (
                    <Collapsible key={status.categoryId} className="rounded-lg border p-3">
                      <CollapsibleTrigger className="w-full group">{header}</CollapsibleTrigger>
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
                })}
            </CardContent>
          </Card>

          {/* Unbudgeted categories */}
          {unbudgetedSpending.length > 0 && (
            <Collapsible open={unbudgetedOpen} onOpenChange={setUnbudgetedOpen}>
              <Card>
                <CollapsibleTrigger asChild>
                  <CardHeader className="cursor-pointer hover:bg-muted/50 transition-colors">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base">Unbudgeted Spending</CardTitle>
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">
                          {unbudgetedSpending.length} categories
                        </span>
                        <ChevronDown className={cn('h-4 w-4 transition-transform', unbudgetedOpen && 'rotate-180')} />
                      </div>
                    </div>
                  </CardHeader>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <CardContent className="space-y-2 pt-0">
                    {unbudgetedSpending.map(({ category, spent }) => (
                      <div key={category.id} className="flex items-center justify-between text-sm py-1">
                        <div className="flex items-center gap-2">
                          <div
                            className="h-3 w-3 rounded-full"
                            style={{ backgroundColor: category.color || '#64748b' }}
                          />
                          <span>{category.name}</span>
                        </div>
                        <span className="font-mono text-muted-foreground">{formatCurrency(spent)}</span>
                      </div>
                    ))}
                  </CardContent>
                </CollapsibleContent>
              </Card>
            </Collapsible>
          )}
        </>
      )}
    </div>
  );
}
