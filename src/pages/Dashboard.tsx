import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useFinance } from '@/contexts/FinanceContext';
import { useUIPreferences } from '@/contexts/UIPreferencesContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { TrendingUp, TrendingDown, DollarSign, CreditCard, Target, RefreshCw, Tags } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { NetWorthChart } from '@/components/NetWorthChart';
import { CategorySpendingChart, CategoryChartMode } from '@/components/CategorySpendingChart';
import { CashFlowChart } from '@/components/CashFlowChart';
import { MonthInsights, PeriodLists } from '@/components/DashboardInsights';
import { getTransactionType } from '@/utils/categoryMatcher';
import { TransactionFiltersComponent } from '@/components/TransactionFilters';
import { applyTransactionFilters, DEFAULT_FILTERS, UNCATEGORIZED_FILTER_ID } from '@/utils/transactionFilters';
import {
  buildSpendIndex,
  calculateAllRangeBudgetStatuses,
  calculateOverallAdherence,
  detectRecurringExpenses,
  monthlyEquivalent,
  totalMonthlyRecurring,
  toMonthKey,
  monthElapsedFraction,
} from '@/utils/budgetCalculations';
import { budgetProgressColorClass } from '@/lib/budgetStatus';
import { formatCurrency, formatCurrency0 } from '@/lib/format';

export default function Dashboard() {
  const { state } = useFinance();
  const { filters, setFilters } = useUIPreferences();
  const navigate = useNavigate();

  // Apply filters to transactions
  const filteredTransactions = useMemo(() => {
    return applyTransactionFilters(state.transactions, filters);
  }, [state.transactions, filters]);

  // Calculate stats with proper refund handling
  const stats = useMemo(() => {
    const incomeTransactions = filteredTransactions.filter(t => getTransactionType(t.amount) === 'INCOME');
    const expenseTransactions = filteredTransactions.filter(t => getTransactionType(t.amount) === 'EXPENSE');

    // Income: sum all positive amounts
    const income = incomeTransactions.reduce((sum, t) => sum + t.amount, 0);

    // Expenses: sum all amounts (negative expenses + positive refunds)
    // Refunds are positive amounts in EXPENSE category, so they reduce the total
    const expenses = expenseTransactions.reduce((sum, t) => {
      // For expenses: amount is negative, so we add it (which subtracts)
      // For refunds: amount is positive, so we add it (which reduces the expense total)
      return sum + t.amount;
    }, 0);

    // Net worth: sum of ALL transactions (all accounts)
    const netWorth = filteredTransactions.reduce((sum, t) => sum + t.amount, 0);

    // Determine date range for projection
    // Priority: Use explicit filter dates if set, otherwise derive from transaction span
    const getDateRangeForProjection = (): { start: Date | null; end: Date | null } => {
      // Helper to get earliest/latest transaction dates
      const getTransactionDateBounds = () => {
        if (filteredTransactions.length === 0) return { earliest: null, latest: null };

        let earliest = new Date(filteredTransactions[0].date);
        let latest = new Date(filteredTransactions[0].date);
        for (const t of filteredTransactions) {
          const tDate = new Date(t.date);
          if (tDate < earliest) earliest = tDate;
          if (tDate > latest) latest = tDate;
        }
        return { earliest, latest };
      };

      // If BOTH dates are explicitly set, use them directly — but never count days
      // that haven't happened yet (month presets end on the last day of the month).
      if (filters.dateRange.startDate && filters.dateRange.endDate) {
        const today = new Date();
        return {
          start: filters.dateRange.startDate,
          end: filters.dateRange.endDate > today ? today : filters.dateRange.endDate,
        };
      }

      // If only START date is set, derive end from transactions
      if (filters.dateRange.startDate && !filters.dateRange.endDate) {
        const { latest } = getTransactionDateBounds();
        return {
          start: filters.dateRange.startDate,
          end: latest
        };
      }

      // If only END date is set, derive start from transactions
      if (!filters.dateRange.startDate && filters.dateRange.endDate) {
        const { earliest } = getTransactionDateBounds();
        return {
          start: earliest,
          end: filters.dateRange.endDate
        };
      }

      // No date filter set - derive full range from transaction dates
      const { earliest, latest } = getTransactionDateBounds();
      return { start: earliest, end: latest };
    };

    const dateRange = getDateRangeForProjection();

    // Calculate days in range (inclusive)
    const daysInRange = (() => {
      if (!dateRange.start || !dateRange.end) return 0;
      const diffTime = Math.abs(dateRange.end.getTime() - dateRange.start.getTime());
      return Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
    })();

    // Net value and 30-day projection
    const netValue = income + expenses; // expenses is already negative
    const thirtyDayProjection = daysInRange > 0 ? (netValue / daysInRange) * 30 : 0;

    // Savings rate: (Income - Expenses) / Income * 100
    const savingsRate = income > 0 ? ((income + expenses) / income) * 100 : 0; // expenses is negative, so income + expenses = income - |expenses|

    return {
      income,
      expenses: Math.abs(expenses), // For display, show absolute value
      expensesRaw: expenses, // Keep raw for calculations
      netWorth,
      thirtyDayProjection,
      daysInRange,
      savingsRate,
      totalTransactions: filteredTransactions.length,
      uncategorized: filteredTransactions.filter(t => !t.categoryId).length,
    };
  }, [filteredTransactions, filters.dateRange]);

  // Totals-by-category chart mode (expenses / income / all)
  const [categoryChartMode, setCategoryChartMode] = useState<CategoryChartMode>('expenses');

  // Budget data for the current month
  const hasBudgets = state.budgets.length > 0;
  const now = useMemo(() => new Date(), []);
  const currentMonthKey = toMonthKey(now.getFullYear(), now.getMonth());

  const budgetStatuses = useMemo(() => {
    if (!hasBudgets) return [];
    const index = buildSpendIndex(state.transactions, filters.accountIds);
    const month = { year: now.getFullYear(), month: now.getMonth() };
    return calculateAllRangeBudgetStatuses(state.budgets, [month], index, currentMonthKey, monthElapsedFraction(now));
  }, [hasBudgets, state.transactions, state.budgets, filters.accountIds, now, currentMonthKey]);

  const budgetAdherence = useMemo(
    () => calculateOverallAdherence(budgetStatuses),
    [budgetStatuses]
  );

  const topBudgetStatuses = useMemo(
    () => [...budgetStatuses].sort((a, b) => b.totalSpent - a.totalSpent).slice(0, 5),
    [budgetStatuses]
  );

  const categoriesMap = useMemo(
    () => new Map(state.categories.map(c => [c.id, c])),
    [state.categories]
  );

  // "This month" insights respect the account filter but not the date filter.
  const accountTransactions = useMemo(
    () => applyTransactionFilters(state.transactions, { ...DEFAULT_FILTERS, accountIds: filters.accountIds }),
    [state.transactions, filters.accountIds],
  );

  // Recurring expense detection
  const recurringExpenses = useMemo(
    () => detectRecurringExpenses(accountTransactions),
    [accountTransactions]
  );

  const monthlyRecurringTotal = useMemo(
    () => totalMonthlyRecurring(recurringExpenses),
    [recurringExpenses]
  );

  return (
    <div className="p-4 md:p-8 space-y-6 md:space-y-8">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold">Dashboard</h1>
        <p className="text-muted-foreground mt-1 text-sm md:text-base">Your financial overview</p>
      </div>

      {/* Getting Started */}
      {filteredTransactions.length === 0 && state.transactions.length > 0 && (
        <Card className="border-accent/50 bg-accent/5">
          <CardHeader>
            <CardTitle>No Transactions Match Filters</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>Try adjusting your filters to see transactions.</p>
          </CardContent>
        </Card>
      )}

      {state.transactions.length === 0 && (
        <Card className="border-accent/50 bg-accent/5">
          <CardHeader>
            <CardTitle>Getting Started</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>Welcome to your finance dashboard! Here's how to get started:</p>
            <ol className="list-decimal list-inside space-y-1 ml-2">
              <li>Go to "Settings & Accounts" to configure your bank accounts</li>
              <li>Go to "Categories & Rules" to add categories, set rules, and configure budgets</li>
              <li>Go to "Transactions" and click "Import CSV" to import from your bank</li>
              <li>Review and adjust categories in the Transactions page</li>
              <li>Check "Budget" to track spending against your monthly budgets</li>
            </ol>
          </CardContent>
        </Card>
      )}

      {/* Filters */}
      <TransactionFiltersComponent filters={filters} onFiltersChange={setFilters} />

      {stats.uncategorized > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/5 px-4 py-3 text-sm">
          <span className="flex items-center gap-2">
            <Tags className="h-4 w-4 text-warning" />
            {stats.uncategorized} transaction{stats.uncategorized !== 1 ? 's are' : ' is'} uncategorised — they're missing from category totals and budgets.
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setFilters({ ...DEFAULT_FILTERS, dateRange: filters.dateRange, accountIds: filters.accountIds, categoryIds: [UNCATEGORIZED_FILTER_ID] });
              navigate('/transactions');
            }}
          >
            Review
          </Button>
        </div>
      )}

      {/* Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2 p-3 md:p-6 md:pb-2">
            <CardTitle className="text-xs md:text-sm font-medium text-muted-foreground">Net Cash Flow</CardTitle>
            <DollarSign className="h-4 w-4 text-primary hidden sm:block" />
          </CardHeader>
          <CardContent className="p-3 pt-0 md:p-6 md:pt-0">
            <div className={`text-lg md:text-2xl font-bold font-mono ${stats.netWorth >= 0 ? 'text-success' : 'text-destructive'}`}>
              {formatCurrency(stats.netWorth)}
            </div>
            <p className="text-xs text-muted-foreground mt-1 hidden md:block">income − expenses</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2 p-3 md:p-6 md:pb-2">
            <CardTitle className="text-xs md:text-sm font-medium text-muted-foreground">
              30-Day Projection
            </CardTitle>
            {stats.thirtyDayProjection >= 0 ? (
              <TrendingUp className="h-4 w-4 text-success hidden sm:block" />
            ) : (
              <TrendingDown className="h-4 w-4 text-destructive hidden sm:block" />
            )}
          </CardHeader>
          <CardContent className="p-3 pt-0 md:p-6 md:pt-0">
            <div className={`text-lg md:text-2xl font-bold font-mono ${
              stats.thirtyDayProjection >= 0 ? 'text-success' : 'text-destructive'
            }`}>
              {formatCurrency(stats.thirtyDayProjection, { signed: true })}
            </div>
            <p className="text-xs text-muted-foreground mt-1 hidden md:block">
              {stats.daysInRange > 0
                ? `Based on ${stats.daysInRange} day${stats.daysInRange !== 1 ? 's' : ''}`
                : 'No data available'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2 p-3 md:p-6 md:pb-2">
            <CardTitle className="text-xs md:text-sm font-medium text-muted-foreground">Savings Rate</CardTitle>
            <TrendingUp className="h-4 w-4 text-success hidden sm:block" />
          </CardHeader>
          <CardContent className="p-3 pt-0 md:p-6 md:pt-0">
            <div className={`text-lg md:text-2xl font-bold font-mono ${stats.savingsRate >= 0 ? 'text-success' : 'text-destructive'}`}>
              {stats.savingsRate.toFixed(1)}%
            </div>
          </CardContent>
        </Card>

        {hasBudgets ? (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2 p-3 md:p-6 md:pb-2">
              <CardTitle className="text-xs md:text-sm font-medium text-muted-foreground">Budget Health</CardTitle>
              <Target className="h-4 w-4 text-primary hidden sm:block" />
            </CardHeader>
            <CardContent className="p-3 pt-0 md:p-6 md:pt-0">
              <div className={cn(
                "text-lg md:text-2xl font-bold font-mono",
                budgetAdherence.adherencePercent > 25 ? "text-success" :
                budgetAdherence.adherencePercent > 0 ? "text-warning" : "text-destructive"
              )}>
                {Math.round(budgetAdherence.adherencePercent)}% left
              </div>
              <p className="text-xs text-muted-foreground mt-1 hidden md:block">
                {formatCurrency0(budgetAdherence.totalSpent)} of {formatCurrency0(budgetAdherence.totalBudgeted)}
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2 p-3 md:p-6 md:pb-2">
              <CardTitle className="text-xs md:text-sm font-medium text-muted-foreground">Transactions</CardTitle>
              <CreditCard className="h-4 w-4 text-accent hidden sm:block" />
            </CardHeader>
            <CardContent className="p-3 pt-0 md:p-6 md:pt-0">
              <div className="text-lg md:text-2xl font-bold font-mono">{stats.totalTransactions}</div>
              {stats.uncategorized > 0 && (
                <p className="text-xs text-warning mt-1">{stats.uncategorized} uncategorized</p>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {state.transactions.length > 0 && (
        <MonthInsights
          transactions={accountTransactions}
          budgets={state.budgets}
          recurring={recurringExpenses}
          categoriesById={categoriesMap}
          accountIds={filters.accountIds}
          now={now}
        />
      )}

      {/* Budget Progress Widget */}
      {hasBudgets && topBudgetStatuses.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Budget Progress</CardTitle>
            <CardDescription>Top categories this month</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {topBudgetStatuses.map(status => {
              const cat = categoriesMap.get(status.categoryId);
              if (!cat) return null;
              return (
                <div key={status.categoryId} className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <div className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: cat.color || '#64748b' }} />
                      <span className="truncate">{cat.name}</span>
                    </div>
                    <span className="font-mono text-xs text-muted-foreground">
                      {formatCurrency0(status.totalSpent)} / {formatCurrency0(status.monthlyBudget)}
                    </span>
                  </div>
                  <Progress value={Math.min(status.averagePercentUsed, 100)} className={cn("h-2", budgetProgressColorClass(status.averageStatus))} />
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Net Worth Chart */}
      <Card>
        <CardHeader>
          <CardTitle>Cumulative Cash Flow</CardTitle>
          <CardDescription>Running total of income − expenses over time (excludes starting balances)</CardDescription>
        </CardHeader>
        <CardContent>
          <NetWorthChart transactions={filteredTransactions} />
        </CardContent>
      </Card>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle>Totals by Category</CardTitle>
            <ToggleGroup
              type="single"
              size="sm"
              value={categoryChartMode}
              onValueChange={(v) => v && setCategoryChartMode(v as CategoryChartMode)}
            >
              <ToggleGroupItem value="expenses" aria-label="Show expense categories" className="text-xs px-2 h-7">Expenses</ToggleGroupItem>
              <ToggleGroupItem value="income" aria-label="Show income categories" className="text-xs px-2 h-7">Income</ToggleGroupItem>
              <ToggleGroupItem value="all" aria-label="Show all categories" className="text-xs px-2 h-7">All</ToggleGroupItem>
            </ToggleGroup>
          </CardHeader>
          <CardContent>
            <CategorySpendingChart
              transactions={filteredTransactions}
              categories={state.categories}
              mode={categoryChartMode}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Income vs Expenses</CardTitle>
            <CardDescription>For the selected period</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col justify-center min-h-[260px] gap-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-5 w-5 text-success" />
                  <span className="text-sm text-muted-foreground">Income</span>
                </div>
                <span className="font-mono font-semibold text-success">{formatCurrency(stats.income)}</span>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <TrendingDown className="h-5 w-5 text-destructive" />
                  <span className="text-sm text-muted-foreground">Expenses</span>
                </div>
                <span className="font-mono font-semibold text-destructive">{formatCurrency(stats.expenses)}</span>
              </div>
              {stats.income + stats.expenses > 0 && (
                <div
                  className="h-3 w-full rounded-full overflow-hidden bg-muted flex"
                  role="img"
                  aria-label={`Income ${Math.round((stats.income / (stats.income + stats.expenses)) * 100)}% versus expenses`}
                >
                  <div className="bg-success h-full" style={{ width: `${(stats.income / (stats.income + stats.expenses)) * 100}%` }} />
                  <div className="bg-destructive h-full" style={{ width: `${(stats.expenses / (stats.income + stats.expenses)) * 100}%` }} />
                </div>
              )}
              <div className="border-t pt-4 flex items-center justify-between">
                <span className="text-sm font-medium">Net</span>
                <span className={cn('font-mono font-bold text-lg', stats.netWorth >= 0 ? 'text-success' : 'text-destructive')}>
                  {formatCurrency(stats.netWorth)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Savings rate</span>
                <span className={cn('font-mono font-semibold', stats.savingsRate >= 0 ? 'text-success' : 'text-destructive')}>
                  {stats.savingsRate.toFixed(1)}%
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Cash Flow</CardTitle>
            <CardDescription>Monthly income vs expenses</CardDescription>
          </CardHeader>
          <CardContent>
            <CashFlowChart transactions={filteredTransactions} />
          </CardContent>
        </Card>

        <PeriodLists transactions={filteredTransactions} categoriesById={categoriesMap} />

        {recurringExpenses.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <RefreshCw className="h-4 w-4" />
                Recurring Expenses
              </CardTitle>
              <CardDescription>
                Est. monthly: {formatCurrency(monthlyRecurringTotal)}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {recurringExpenses.slice(0, 8).map((expense, i) => (
                  <div key={i} className="flex justify-between text-sm">
                    <span className="truncate mr-4">{expense.description}</span>
                    <span className="font-mono text-muted-foreground flex-shrink-0">
                      {formatCurrency(monthlyEquivalent(expense))}/mo
                    </span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
