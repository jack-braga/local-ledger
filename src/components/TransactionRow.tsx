import { memo, CSSProperties } from 'react';
import { Transaction, Account, Category } from '@/types/finance';
import { getTransactionType } from '@/utils/categoryMatcher';
import { formatDisplayDate } from '@/lib/dates';
import { formatCurrency } from '@/lib/format';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { CategorySelect } from '@/components/CategorySelect';
import { toast } from '@/hooks/use-toast';
import { Edit, Trash2, MoreVertical, Copy, StickyNote, History, Sparkles } from 'lucide-react';

const TYPE_BADGE_CLASS = {
  INCOME: 'bg-success/10 text-success border-success/20',
  EXPENSE: 'bg-destructive/10 text-destructive border-destructive/20',
} as const;

interface TransactionRowProps {
  transaction: Transaction;
  account: Account | undefined;
  category: Category | undefined;
  categories: Category[];
  isSelected: boolean;
  isCompressed: boolean;
  /** Must be referentially stable (a module constant) for memoisation to work. */
  style: CSSProperties;
  gridTemplateColumns: string;
  onSelect: (id: string) => void;
  onCategoryChange: (transactionId: string, categoryId: string | null) => void;
  onEdit: (transaction: Transaction) => void;
  onDelete: (transaction: Transaction) => void;
  onShowSimilar: (transaction: Transaction) => void;
  /** Category suggested from similar past transactions (only for uncategorised rows). */
  suggestion?: Category;
}

async function copyDescription(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast({ title: 'Copied', description: 'Description copied to clipboard' });
  } catch {
    toast({ title: 'Copy failed', description: 'Clipboard access was denied.', variant: 'destructive' });
  }
}

/**
 * One row of the virtualised transaction list. Memoised with React's default
 * shallow comparison: transactions/accounts/categories are immutable (the reducer
 * replaces changed objects), and the parent passes stable callbacks, so a row
 * re-renders exactly when something it shows has changed.
 */
export const TransactionRow = memo(function TransactionRow({
  transaction,
  account,
  category,
  categories,
  isSelected,
  isCompressed,
  style,
  gridTemplateColumns,
  onSelect,
  onCategoryChange,
  onEdit,
  onDelete,
  onShowSimilar,
  suggestion,
}: TransactionRowProps) {
  const type = getTransactionType(transaction.amount);
  const cellPadding = isCompressed ? 'py-2' : 'py-5';

  return (
    <div
      className={`grid border-b transition-colors hover:bg-muted/50 text-sm ${isCompressed ? 'h-[40px]' : ''} ${isSelected ? 'bg-muted/40' : ''}`}
      style={{ ...style, gridTemplateColumns }}
      data-testid="transaction-row"
    >
      <div className={`${cellPadding} px-4 flex items-center`}>
        <Checkbox
          checked={isSelected}
          onCheckedChange={() => onSelect(transaction.id)}
          aria-label={`Select ${transaction.description}`}
        />
      </div>

      <div className={`${cellPadding} px-4 font-mono text-sm flex items-center`}>{formatDisplayDate(transaction.date)}</div>

      <div className={`${cellPadding} px-4 flex items-center gap-2 min-w-0`}>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 flex-shrink-0"
          aria-label="Copy description"
          onClick={e => {
            e.stopPropagation();
            void copyDescription(transaction.description);
          }}
        >
          <Copy className="h-3 w-3" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 flex-shrink-0"
          aria-label="Show similar past transactions"
          title="Similar past transactions"
          onClick={() => onShowSimilar(transaction)}
        >
          <History className="h-3 w-3" />
        </Button>
        <span className="truncate flex-1" title={transaction.description}>
          {transaction.description}
        </span>
        {transaction.notes && (
          <span title={transaction.notes} className="flex-shrink-0 text-muted-foreground">
            <StickyNote className="h-3.5 w-3.5" aria-label="Has notes" />
          </span>
        )}
      </div>

      <div className={`${cellPadding} px-4 flex items-center min-w-0`}>
        {account && (
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-3 w-3 rounded-full flex-shrink-0" style={{ backgroundColor: account.color }} />
            <span className="text-sm truncate">{account.name}</span>
          </div>
        )}
      </div>

      <div className={`${cellPadding} px-4 flex items-center`}>
        <Badge variant="outline" className={TYPE_BADGE_CLASS[type]}>
          {type}
        </Badge>
      </div>

      <div className={`${isCompressed ? 'py-1' : 'py-4'} px-4 flex items-center gap-1 min-w-0`}>
        {suggestion && (
          <Button
            variant="outline"
            size="sm"
            className="h-8 px-2 min-w-0 max-w-[60%] border-dashed text-xs text-primary"
            title={`Similar transactions were categorised as ${suggestion.name} — click to apply`}
            aria-label={`Apply suggested category ${suggestion.name}`}
            onClick={() => onCategoryChange(transaction.id, suggestion.id)}
          >
            <Sparkles className="h-3 w-3 mr-1 flex-shrink-0" />
            <span className="truncate">{suggestion.name}</span>
          </Button>
        )}
        <CategorySelect
          value={category ? category.id : null}
          onChange={categoryId => onCategoryChange(transaction.id, categoryId)}
          categories={categories}
          noneLabel="-"
          triggerClassName={suggestion ? 'min-w-0 flex-1 h-8' : 'min-w-[150px] w-full h-8'}
          aria-label="Category"
        />
      </div>

      <div
        className={`${cellPadding} px-4 flex items-center justify-end font-mono font-semibold ${
          transaction.amount >= 0 ? 'text-success' : 'text-destructive'
        }`}
      >
        {formatCurrency(transaction.amount, { signed: true })}
      </div>

      <div className={`${isCompressed ? 'py-1' : 'py-4'} px-4 flex items-center`}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Transaction actions">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => onEdit(transaction)}>
              <Edit className="h-4 w-4 mr-2" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onDelete(transaction)} className="text-destructive">
              <Trash2 className="h-4 w-4 mr-2" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
});
