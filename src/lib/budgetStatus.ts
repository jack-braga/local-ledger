import { BudgetStatusLevel } from '@/types/finance';

/**
 * Shared mapping from a budget status level to Tailwind classes, so the Dashboard
 * and Budget page stay in visual sync. The `[&>div]:` selector targets the inner
 * indicator of the shadcn <Progress> component.
 */
export function budgetProgressColorClass(level: BudgetStatusLevel): string {
  switch (level) {
    case 'under':
      return '[&>div]:bg-[hsl(var(--success))]';
    case 'warning':
      return '[&>div]:bg-[hsl(var(--warning))]';
    case 'danger':
    case 'over':
      return '[&>div]:bg-[hsl(var(--destructive))]';
    default:
      return '';
  }
}

export function budgetTextColorClass(level: BudgetStatusLevel): string {
  switch (level) {
    case 'under':
      return 'text-[hsl(var(--success))]';
    case 'warning':
      return 'text-[hsl(var(--warning))]';
    case 'danger':
    case 'over':
      return 'text-destructive';
    default:
      return '';
  }
}
