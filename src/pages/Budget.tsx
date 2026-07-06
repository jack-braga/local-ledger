import { useState, useMemo } from 'react';
import { useFinance } from '@/contexts/FinanceContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { ChevronLeft, ChevronRight, ChevronDown, Target, TrendingDown, TrendingUp, Wallet, AlertTriangle } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, Legend } from 'recharts';
import {
  calculateAllBudgetStatuses,
  calculateOverallBudgetAdherence,
  getMonthTransactions,
  calculateCategorySpent,
} from '@/utils/budgetCalculations';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function getStatusColor(status: string): string {
  switch (status) {
    case 'under': return 'hsl(var(--success))';
    case 'warning': return 'hsl(var(--warning))';
    case 'danger': return 'hsl(var(--destructive))';
    case 'over': return 'hsl(var(--destructive))';
    default: return 'hsl(var(--primary))';
  }
}

function getProgressColorClass(status: string): string {
  switch (status) {
    case 'under': return '[&>div]:bg-[hsl(var(--success))]';
    case 'warning': return '[&>div]:bg-[hsl(var(--warning))]';
    case 'danger':
    case 'over': return '[&>div]:bg-[hsl(var(--destructive))]';
    default: return '';
  }
}

export default function Budget() {
  const { state } = useFinance();
  const [selectedMonth, setSelectedMonth] = useState(() => ({
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
  }));
  const [unbudgetedOpen, setUnbudgetedOpen] = useState(false);

  const budgetStatuses = useMemo(
    () => calculateAllBudgetStatuses(
      selectedMonth.year,
      selectedMonth.month,
      state.transactions,
      state.budgets
    ),
    [selectedMonth.year, selectedMonth.month, state.transactions, state.budgets]
  );

  const overall = useMemo(
    () => calculateOverallBudgetAdherence(budgetStatuses),
    [budgetStatuses]
  );

  const categoriesMap = useMemo(
    () => new Map(state.categories.map(c => [c.id, c])),
    [state.categories]
  );

  const budgetedCategoryIds = useMemo(
    () => new Set(state.budgets.map(b => b.categoryId)),
    [state.budgets]
  );

  const unbudgetedSpending = useMemo(() => {
    const monthTxns = getMonthTransactions(state.transactions, selectedMonth.year, selectedMonth.month);
    const unbudgetedCats = state.categories.filter(c => !budgetedCategoryIds.has(c.id));
    return unbudgetedCats.map(cat => {
      const spent = calculateCategorySpent(monthTxns, cat.id);
      return { category: cat, spent };
    }).filter(item => item.spent > 0);
  }, [state.transactions, state.categories, selectedMonth.year, selectedMonth.month, budgetedCategoryIds]);

  const chartData = useMemo(() => {
    return budgetStatuses
      .sort((a, b) => b.spent - a.spent)
      .map(s => {
        const cat = categoriesMap.get(s.categoryId);
        return {
          name: cat?.name ?? 'Unknown',
          budget: s.effectiveBudget,
          spent: s.spent,
          color: cat?.color ?? '#64748b',
        };
      });
  }, [budgetStatuses, categoriesMap]);

  const navigateMonth = (delta: number) => {
    setSelectedMonth(prev => {
      let m = prev.month + delta;
      let y = prev.year;
      if (m > 11) { m = 0; y++; }
      if (m < 0) { m = 11; y--; }
      return { year: y, month: m };
    });
  };

  const hasBudgets = state.budgets.length > 0;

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
              Go to Categories & Rules and edit a category to add a budget amount.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header with month selector */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">Budget</h1>
          <p className="text-muted-foreground mt-1 text-sm md:text-base">Track your spending against monthly budgets</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={() => navigateMonth(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm font-medium min-w-[140px] text-center">
            {MONTH_NAMES[selectedMonth.month]} {selectedMonth.year}
          </span>
          <Button variant="outline" size="icon" onClick={() => navigateMonth(1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Overview cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Total Budgeted</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-xl md:text-2xl font-bold font-mono">
              ${overall.totalBudgeted.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Total Spent</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-xl md:text-2xl font-bold font-mono text-destructive">
              ${overall.totalSpent.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Remaining</CardDescription>
          </CardHeader>
          <CardContent>
            <p className={cn(
              "text-xl md:text-2xl font-bold font-mono",
              overall.totalRemaining >= 0 ? "text-[hsl(var(--success))]" : "text-destructive"
            )}>
              {overall.totalRemaining < 0 ? '-' : ''}${Math.abs(overall.totalRemaining).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Budget Health</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              {overall.adherencePercent > 25 ? (
                <TrendingUp className="h-5 w-5 text-[hsl(var(--success))]" />
              ) : overall.adherencePercent > 0 ? (
                <AlertTriangle className="h-5 w-5 text-[hsl(var(--warning))]" />
              ) : (
                <TrendingDown className="h-5 w-5 text-destructive" />
              )}
              <p className={cn(
                "text-xl md:text-2xl font-bold",
                overall.adherencePercent > 25 ? "text-[hsl(var(--success))]" :
                overall.adherencePercent > 0 ? "text-[hsl(var(--warning))]" : "text-destructive"
              )}>
                {Math.round(overall.adherencePercent)}%
              </p>
            </div>
            <p className="text-xs text-muted-foreground mt-1">remaining</p>
          </CardContent>
        </Card>
      </div>

      {/* Budget vs Actual Chart */}
      {chartData.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Budget vs Actual</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={chartData} barGap={2}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis
                  dataKey="name"
                  tick={{ fill: 'hsl(var(--foreground))', fontSize: 12 }}
                  angle={-45}
                  textAnchor="end"
                  height={80}
                />
                <YAxis
                  tick={{ fill: 'hsl(var(--foreground))' }}
                  tickFormatter={(value) => `$${value.toLocaleString()}`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'hsl(var(--popover))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: '0.5rem',
                  }}
                  formatter={(value: number, name: string) => [
                    `$${value.toFixed(2)}`,
                    name,
                  ]}
                />
                <Legend />
                <Bar dataKey="budget" name="Budget" opacity={0.35}>
                  {chartData.map((entry, index) => (
                    <Cell key={index} fill={entry.color} />
                  ))}
                </Bar>
                <Bar dataKey="spent" name="Spent">
                  {chartData.map((entry, index) => (
                    <Cell key={index} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {/* Per-category progress bars */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Category Budgets</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {budgetStatuses
            .sort((a, b) => b.percentUsed - a.percentUsed)
            .map(status => {
              const cat = categoriesMap.get(status.categoryId);
              if (!cat) return null;
              return (
                <div key={status.categoryId} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <div
                        className="h-3 w-3 rounded-full flex-shrink-0"
                        style={{ backgroundColor: cat.color || '#64748b' }}
                      />
                      <span className="font-medium truncate">{cat.name}</span>
                      {status.rolloverAmount !== 0 && (
                        <Badge variant="outline" className="text-xs">
                          {status.rolloverAmount > 0 ? '+' : ''}${status.rolloverAmount.toFixed(0)} rollover
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className="font-mono text-xs">
                        ${status.spent.toFixed(2)} / ${status.effectiveBudget.toFixed(2)}
                      </span>
                      {status.status === 'over' && (
                        <Badge variant="destructive" className="text-xs">
                          Over by ${Math.abs(status.remaining).toFixed(2)}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <Progress
                    value={Math.min(status.percentUsed, 100)}
                    className={cn("h-3", getProgressColorClass(status.status))}
                  />
                </div>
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
                    <ChevronDown className={cn(
                      "h-4 w-4 transition-transform",
                      unbudgetedOpen && "rotate-180"
                    )} />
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
                    <span className="font-mono text-muted-foreground">${spent.toFixed(2)}</span>
                  </div>
                ))}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>
      )}
    </div>
  );
}
