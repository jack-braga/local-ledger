import { useMemo } from 'react';
import { format } from 'date-fns';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CategoryDot } from '@/components/CategorySelect';
import { Category, CategoryBudget, RecurringExpense, Transaction } from '@/types/finance';
import { cn } from '@/lib/utils';
import { formatCurrency, formatCurrency0 } from '@/lib/format';
import { formatDisplayDate } from '@/lib/dates';
import { CalendarClock, Gauge, PiggyBank, ArrowUpDown, Receipt, Store } from 'lucide-react';
import {
  buildSpendIndex,
  calculateAllRangeBudgetStatuses,
  daysLeftInMonth,
  monthElapsedFraction,
  toMonthKey,
} from '@/utils/budgetCalculations';
import { categoryMovers, largestExpenses, monthToDateComparison, topMerchants, upcomingBills } from '@/utils/insights';

function InsightTile({
  icon: Icon,
  label,
  value,
  valueClass,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: React.ReactNode;
  valueClass?: string;
  children?: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2 p-3 md:p-6 md:pb-2 space-y-0">
        <CardTitle className="text-xs md:text-sm font-medium text-muted-foreground">{label}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground hidden sm:block" />
      </CardHeader>
      <CardContent className="p-3 pt-0 md:p-6 md:pt-0">
        <div className={cn('text-lg md:text-2xl font-bold font-mono', valueClass)}>{value}</div>
        {children && <div className="text-xs text-muted-foreground mt-1 space-y-0.5">{children}</div>}
      </CardContent>
    </Card>
  );
}

interface MonthInsightsProps {
  /** Transactions limited by the account filter only — these tiles are always about *this month*. */
  transactions: Transaction[];
  budgets: CategoryBudget[];
  recurring: RecurringExpense[];
  categoriesById: Map<string, Category>;
  accountIds: string[];
  now: Date;
}

/** "This month" tiles: pace vs your norm, upcoming bills, safe-to-spend, biggest change. */
export function MonthInsights({ transactions, budgets, recurring, categoriesById, accountIds, now }: MonthInsightsProps) {
  const mtd = useMemo(() => monthToDateComparison(transactions, now), [transactions, now]);
  const bills = useMemo(() => upcomingBills(recurring, now, 14), [recurring, now]);
  const movers = useMemo(() => categoryMovers(transactions, now, { limit: 2 }), [transactions, now]);

  const budgetLeft = useMemo(() => {
    if (budgets.length === 0) return null;
    const index = buildSpendIndex(transactions, accountIds);
    const month = { year: now.getFullYear(), month: now.getMonth() };
    const statuses = calculateAllRangeBudgetStatuses(budgets, [month], index, toMonthKey(month.year, month.month), monthElapsedFraction(now));
    const left = statuses.reduce((sum, s) => sum + Math.max(0, s.monthlyBudget - s.totalSpent), 0);
    return { left, perDay: left / daysLeftInMonth(now) };
  }, [budgets, transactions, accountIds, now]);

  const billsTotal = bills.reduce((s, b) => s + b.amount, 0);
  const dayLabel = format(now, 'do');
  const projected = mtd.spentToDate / monthElapsedFraction(now);
  const change = mtd.changePercent;

  return (
    <div className="space-y-2">
      <h2 className="text-sm font-medium text-muted-foreground">This month</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-6">
        <InsightTile
          icon={Gauge}
          label="Spending vs usual"
          value={formatCurrency0(mtd.spentToDate)}
          valueClass={change !== null && change > 10 ? 'text-destructive' : change !== null && change < -10 ? 'text-success' : undefined}
        >
          {change === null ? (
            <p>Not enough history to compare yet</p>
          ) : (
            <p>
              <span className={cn('font-medium', change > 0 ? 'text-destructive' : 'text-success')}>
                {Math.abs(change) < 1 ? 'Same as' : `${Math.round(Math.abs(change))}% ${change > 0 ? 'more than' : 'less than'}`}
              </span>{' '}
              usual by the {dayLabel} (avg of {mtd.monthsCompared} mo: {formatCurrency0(mtd.typicalToDate)})
            </p>
          )}
        </InsightTile>

        <InsightTile icon={CalendarClock} label="Bills due in 14 days" value={formatCurrency0(billsTotal)}>
          {bills.length === 0 ? (
            <p>No recurring bills expected</p>
          ) : (
            bills.slice(0, 3).map(b => (
              <p key={`${b.description}-${b.daysUntil}`} className="flex justify-between gap-2">
                <span className="truncate">{b.description}</span>
                <span className="shrink-0">{b.daysUntil === 0 ? 'today' : `${b.daysUntil}d`}</span>
              </p>
            ))
          )}
        </InsightTile>

        {budgetLeft ? (
          <InsightTile
            icon={PiggyBank}
            label="Safe to spend / day"
            value={formatCurrency(budgetLeft.perDay)}
            valueClass={budgetLeft.left > 0 ? 'text-success' : 'text-destructive'}
          >
            <p>
              {formatCurrency0(budgetLeft.left)} of budget left for {daysLeftInMonth(now)} days
            </p>
          </InsightTile>
        ) : (
          <InsightTile icon={PiggyBank} label="On pace for" value={formatCurrency0(projected)}>
            <p>
              this month at the current rate
              {mtd.typicalFullMonth > 0 && ` (usual: ${formatCurrency0(mtd.typicalFullMonth)})`}
            </p>
          </InsightTile>
        )}

        <InsightTile
          icon={ArrowUpDown}
          label="Biggest change"
          value={
            movers[0] ? (
              <span className={movers[0].delta > 0 ? 'text-destructive' : 'text-success'}>
                {movers[0].delta > 0 ? '+' : '−'}
                {formatCurrency0(Math.abs(movers[0].delta))}
              </span>
            ) : (
              '—'
            )
          }
        >
          {movers.length === 0 ? (
            <p>Spending is in line with usual</p>
          ) : (
            movers.map(m => {
              const cat = categoriesById.get(m.categoryId);
              return (
                <p key={m.categoryId} className="flex items-center gap-1.5">
                  <CategoryDot color={cat?.color} className="h-2 w-2" />
                  <span className="truncate">{cat?.name ?? 'Uncategorised'}</span>
                  <span className="shrink-0">
                    {m.delta > 0 ? '+' : '−'}
                    {formatCurrency0(Math.abs(m.delta))} vs usual
                  </span>
                </p>
              );
            })
          )}
        </InsightTile>
      </div>
    </div>
  );
}

interface PeriodListsProps {
  /** Transactions matching all the dashboard filters (the selected period). */
  transactions: Transaction[];
  categoriesById: Map<string, Category>;
}

/** "Where did it go?" — biggest single expenses and top merchants for the filtered period. */
export function PeriodLists({ transactions, categoriesById }: PeriodListsProps) {
  const largest = useMemo(() => largestExpenses(transactions, 6), [transactions]);
  const merchants = useMemo(() => topMerchants(transactions, 6), [transactions]);
  if (largest.length === 0) return null;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Receipt className="h-4 w-4" />
            Largest Expenses
          </CardTitle>
          <CardDescription>Biggest single transactions in the selected period</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {largest.map(t => {
            const cat = t.categoryId ? categoriesById.get(t.categoryId) : undefined;
            return (
              <div key={t.id} className="flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate" title={t.description}>{t.description}</p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    {formatDisplayDate(t.date)}
                    {cat && (
                      <>
                        · <CategoryDot color={cat.color} className="h-2 w-2" /> {cat.name}
                      </>
                    )}
                  </p>
                </div>
                <span className="font-mono text-destructive shrink-0">{formatCurrency(t.amount)}</span>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Store className="h-4 w-4" />
            Top Merchants
          </CardTitle>
          <CardDescription>Where your money went in the selected period</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {merchants.map(m => (
            <div key={m.key} className="flex items-center justify-between gap-3 text-sm">
              <div className="min-w-0">
                <p className="truncate" title={m.label}>{m.label}</p>
                <p className="text-xs text-muted-foreground">
                  {m.count} transaction{m.count !== 1 ? 's' : ''}
                </p>
              </div>
              <span className="font-mono shrink-0">{formatCurrency(m.total)}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
