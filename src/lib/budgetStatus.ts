import { BudgetStatusLevel } from '@/types/finance';

/**
 * Shared mapping from a budget status level to a Tailwind class for the inner
 * indicator of the shadcn <Progress> component, so the Dashboard and Budget page
 * stay in visual sync. Uses the repo's named colour tokens (see tailwind.config).
 */
export function budgetProgressColorClass(level: BudgetStatusLevel): string {
  switch (level) {
    case 'under':
      return '[&>div]:bg-success';
    case 'warning':
      return '[&>div]:bg-warning';
    case 'danger':
    case 'over':
      return '[&>div]:bg-destructive';
    default:
      return '';
  }
}
