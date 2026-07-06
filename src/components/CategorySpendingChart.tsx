import { useMemo } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, ReferenceLine } from 'recharts';
import { Transaction, Category } from '@/types/finance';
import { formatCurrency, formatCurrency0 } from '@/lib/format';

export type CategoryChartMode = 'all' | 'expenses' | 'income';

interface CategorySpendingChartProps {
  transactions: Transaction[];
  categories: Category[];
  mode?: CategoryChartMode;
}

function truncateLabel(label: string, max = 12): string {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

export function CategorySpendingChart({
  transactions,
  categories,
  mode = 'all',
}: CategorySpendingChartProps) {
  const chartData = useMemo(() => {
    // Group by category and calculate net total (income positive, expense negative).
    const categoryTotals = new Map<string, { name: string; total: number; color: string }>();

    for (const transaction of transactions) {
      const categoryId = transaction.categoryId || 'uncategorized';
      const category = categories.find(c => c.id === categoryId);

      const currentTotal = categoryTotals.get(categoryId)?.total || 0;
      categoryTotals.set(categoryId, {
        name: category?.name || 'Uncategorized',
        total: currentTotal + transaction.amount,
        color: category?.color || '#64748b',
      });
    }

    return Array.from(categoryTotals.values())
      .filter(item => item.total !== 0)
      .filter(item =>
        mode === 'expenses' ? item.total < 0 : mode === 'income' ? item.total > 0 : true,
      )
      // In expenses/income mode show the magnitude (upward bars); in 'all' keep the sign.
      .map(item => ({
        name: item.name,
        value: mode === 'all' ? item.total : Math.abs(item.total),
        color: item.color,
      }))
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
      .slice(0, 10);
  }, [transactions, categories, mode]);

  const tooltipLabel = mode === 'expenses' ? 'Spent' : mode === 'income' ? 'Received' : 'Net Total';

  if (chartData.length === 0) {
    return (
      <div className="h-[300px] flex items-center justify-center text-muted-foreground">
        No transaction data available
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={300}>
      <BarChart data={chartData}>
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
        <XAxis
          dataKey="name"
          tick={{ fill: 'hsl(var(--foreground))' }}
          tickFormatter={(value: string) => truncateLabel(value)}
          angle={-45}
          textAnchor="end"
          height={100}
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
          formatter={(value: number) => [formatCurrency(value), tooltipLabel]}
        />
        {mode === 'all' && <ReferenceLine y={0} stroke="hsl(var(--border))" />}
        <Bar dataKey="value" fill="hsl(var(--primary))">
          {chartData.map((entry, index) => (
            <Cell
              key={index}
              fill={entry.color}
              // recharts types `radius` as string|number, but a per-corner tuple works at runtime
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              radius={(entry.value >= 0 ? [8, 8, 0, 0] : [0, 0, 8, 8]) as any}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
