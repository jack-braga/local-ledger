import { Transaction, CategoryBudget, BudgetStatus, BudgetStatusLevel, RecurringExpense } from '@/types/finance';

export function getMonthTransactions(
  transactions: Transaction[],
  year: number,
  month: number,
  accountIds?: string[]
): Transaction[] {
  return transactions.filter(t => {
    const d = new Date(t.date);
    if (d.getFullYear() !== year || d.getMonth() !== month) return false;
    if (accountIds && accountIds.length > 0 && !accountIds.includes(t.accountId)) return false;
    return true;
  });
}

export function calculateCategorySpent(
  transactions: Transaction[],
  categoryId: string
): number {
  return transactions
    .filter(t => t.categoryId === categoryId && t.amount < 0)
    .reduce((sum, t) => sum + Math.abs(t.amount), 0);
}

function getEarliestTransactionMonth(transactions: Transaction[]): { year: number; month: number } | null {
  if (transactions.length === 0) return null;
  let earliest = new Date(transactions[0].date);
  for (let i = 1; i < transactions.length; i++) {
    const d = new Date(transactions[i].date);
    if (d < earliest) earliest = d;
  }
  return { year: earliest.getFullYear(), month: earliest.getMonth() };
}

export function calculateRollover(
  categoryId: string,
  upToYear: number,
  upToMonth: number,
  transactions: Transaction[],
  budgets: CategoryBudget[]
): number {
  const budget = budgets.find(b => b.categoryId === categoryId);
  if (!budget || !budget.rolloverEnabled) return 0;

  const earliest = getEarliestTransactionMonth(transactions);
  if (!earliest) return 0;

  let rollover = 0;
  let y = earliest.year;
  let m = earliest.month;

  while (y < upToYear || (y === upToYear && m < upToMonth)) {
    const monthTxns = getMonthTransactions(transactions, y, m);
    const spent = calculateCategorySpent(monthTxns, categoryId);
    rollover += budget.monthlyAmount - spent;

    m++;
    if (m > 11) {
      m = 0;
      y++;
    }
  }

  return rollover;
}

export function calculateBudgetStatus(
  categoryId: string,
  year: number,
  month: number,
  transactions: Transaction[],
  budgets: CategoryBudget[],
  accountIds?: string[]
): BudgetStatus | null {
  const budget = budgets.find(b => b.categoryId === categoryId);
  if (!budget) return null;

  const monthTxns = getMonthTransactions(transactions, year, month, accountIds);
  const spent = calculateCategorySpent(monthTxns, categoryId);
  const rolloverAmount = calculateRollover(categoryId, year, month, transactions, budgets);
  const effectiveBudget = budget.monthlyAmount + rolloverAmount;
  const remaining = effectiveBudget - spent;
  const percentUsed = effectiveBudget > 0 ? (spent / effectiveBudget) * 100 : (spent > 0 ? 100 : 0);

  let status: BudgetStatusLevel;
  if (percentUsed > 100) status = 'over';
  else if (percentUsed >= 90) status = 'danger';
  else if (percentUsed >= 75) status = 'warning';
  else status = 'under';

  return {
    categoryId,
    budgeted: budget.monthlyAmount,
    spent,
    remaining,
    rolloverAmount,
    effectiveBudget,
    percentUsed,
    status,
  };
}

export function calculateAllBudgetStatuses(
  year: number,
  month: number,
  transactions: Transaction[],
  budgets: CategoryBudget[],
  accountIds?: string[]
): BudgetStatus[] {
  return budgets
    .map(b => calculateBudgetStatus(b.categoryId, year, month, transactions, budgets, accountIds))
    .filter((s): s is BudgetStatus => s !== null);
}

export function calculateOverallBudgetAdherence(statuses: BudgetStatus[]): {
  totalBudgeted: number;
  totalSpent: number;
  totalRemaining: number;
  adherencePercent: number;
} {
  const totalBudgeted = statuses.reduce((sum, s) => sum + s.effectiveBudget, 0);
  const totalSpent = statuses.reduce((sum, s) => sum + s.spent, 0);
  const totalRemaining = totalBudgeted - totalSpent;
  const adherencePercent = totalBudgeted > 0 ? ((totalBudgeted - totalSpent) / totalBudgeted) * 100 : 0;

  return { totalBudgeted, totalSpent, totalRemaining, adherencePercent };
}

function normalizeDescription(desc: string): string {
  return desc
    .toLowerCase()
    .trim()
    .replace(/\s+\d{2}[/\-]\d{2}[/\-]?\d{0,4}\s*$/g, '')
    .replace(/\s+#\d+\s*$/g, '')
    .replace(/\s{2,}/g, ' ');
}

export function detectRecurringExpenses(
  transactions: Transaction[],
  minOccurrences: number = 3
): RecurringExpense[] {
  const expenses = transactions.filter(t => t.amount < 0);
  const groups = new Map<string, Transaction[]>();

  for (const t of expenses) {
    const key = normalizeDescription(t.description);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }

  const recurring: RecurringExpense[] = [];

  for (const [, txns] of groups) {
    if (txns.length < minOccurrences) continue;

    const sorted = [...txns].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const amounts = sorted.map(t => Math.abs(t.amount));
    const mean = amounts.reduce((s, a) => s + a, 0) / amounts.length;

    if (mean === 0) continue;

    const variance = amounts.reduce((s, a) => s + (a - mean) ** 2, 0) / amounts.length;
    const stddev = Math.sqrt(variance);
    const cv = stddev / mean;

    if (cv > 0.15) continue;

    const intervals: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const days = (new Date(sorted[i].date).getTime() - new Date(sorted[i - 1].date).getTime()) / (1000 * 60 * 60 * 24);
      intervals.push(days);
    }

    const avgInterval = intervals.reduce((s, d) => s + d, 0) / intervals.length;

    const isMonthly = avgInterval >= 25 && avgInterval <= 35;
    const isBiWeekly = avgInterval >= 12 && avgInterval <= 16;
    const isWeekly = avgInterval >= 5 && avgInterval <= 9;

    if (!isMonthly && !isBiWeekly && !isWeekly) continue;

    recurring.push({
      description: sorted[0].description,
      averageAmount: -mean,
      frequency: Math.round(avgInterval),
      occurrenceCount: sorted.length,
      categoryId: sorted[sorted.length - 1].categoryId,
      lastDate: sorted[sorted.length - 1].date,
    });
  }

  return recurring.sort((a, b) => a.averageAmount - b.averageAmount);
}
