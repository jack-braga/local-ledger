import { Check, TrendingUp, AlertTriangle, AlertCircle, type LucideIcon } from 'lucide-react';
import { BudgetStatusLevel } from '@/types/finance';

/**
 * Non-colour signal for a budget status (icon + short label), so status isn't
 * conveyed by colour alone (WCAG 1.4.1). Paired with the colour classes below.
 */
export function budgetStatusMeta(level: BudgetStatusLevel): { label: string; Icon: LucideIcon } {
  switch (level) {
    case 'under':
      return { label: 'On track', Icon: Check };
    case 'warning':
      return { label: 'Watch', Icon: TrendingUp };
    case 'danger':
      return { label: 'Near limit', Icon: AlertTriangle };
    case 'over':
      return { label: 'Over', Icon: AlertCircle };
  }
}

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

export function budgetTextColorClass(level: BudgetStatusLevel): string {
  switch (level) {
    case 'under':
      return 'text-success';
    case 'warning':
      return 'text-warning';
    case 'danger':
    case 'over':
      return 'text-destructive';
    default:
      return '';
  }
}
