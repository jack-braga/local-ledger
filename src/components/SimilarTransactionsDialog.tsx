import { useMemo } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CategoryDot } from '@/components/CategorySelect';
import { Account, Category, Transaction } from '@/types/finance';
import { SimilarMatch, suggestCategory } from '@/utils/similarTransactions';
import { formatDisplayDate } from '@/lib/dates';
import { formatCurrency } from '@/lib/format';
import { History, Search, StickyNote, Wand2 } from 'lucide-react';

interface SimilarTransactionsDialogProps {
  transaction: Transaction | null;
  matches: SimilarMatch[];
  categoriesById: Map<string, Category>;
  accountsById: Map<string, Account>;
  onOpenChange: (open: boolean) => void;
  /** Set the category on the given transactions. */
  onApplyCategory: (transactionIds: string[], categoryId: string) => void;
  /** Filter the main list down to this merchant. */
  onShowInList: () => void;
}

/**
 * "What was this?" — lists past transactions with a similar description, how
 * they were categorised and any notes, with one-click reuse of that category.
 */
export function SimilarTransactionsDialog({
  transaction,
  matches,
  categoriesById,
  accountsById,
  onOpenChange,
  onApplyCategory,
  onShowInList,
}: SimilarTransactionsDialogProps) {
  const suggestion = useMemo(() => suggestCategory(matches), [matches]);
  const suggested = suggestion ? categoriesById.get(suggestion.categoryId) : undefined;
  const uncategorisedSimilar = matches.filter(m => !m.transaction.categoryId).map(m => m.transaction.id);
  const total = matches.reduce((sum, m) => sum + m.transaction.amount, 0);

  return (
    <Dialog open={transaction !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-5 w-5" />
            Similar past transactions
          </DialogTitle>
          <DialogDescription className="break-words">{transaction?.description}</DialogDescription>
        </DialogHeader>

        {matches.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No similar transactions found. This looks like the first time you've seen this merchant.
          </p>
        ) : (
          <>
            <div className="rounded-lg border bg-muted/40 p-3 space-y-2 text-sm">
              <p>
                <strong>{matches.length}</strong> similar transaction{matches.length !== 1 ? 's' : ''}, totalling{' '}
                <span className="font-mono">{formatCurrency(total, { signed: true })}</span>.
              </p>
              {suggested && suggestion ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex items-center gap-1.5">
                    Usually categorised as
                    <CategoryDot color={suggested.color} />
                    <strong>{suggested.name}</strong>
                    <span className="text-muted-foreground">
                      ({suggestion.count} of {suggestion.categorisedCount})
                    </span>
                  </span>
                  {transaction && transaction.categoryId !== suggested.id && (
                    <Button size="sm" variant="secondary" onClick={() => onApplyCategory([transaction.id], suggested.id)}>
                      Use {suggested.name}
                    </Button>
                  )}
                  {uncategorisedSimilar.length > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        onApplyCategory(
                          transaction && !transaction.categoryId ? [transaction.id, ...uncategorisedSimilar] : uncategorisedSimilar,
                          suggested.id,
                        )
                      }
                    >
                      <Wand2 className="h-3.5 w-3.5 mr-1.5" />
                      Also categorise {uncategorisedSimilar.length} uncategorised
                    </Button>
                  )}
                </div>
              ) : (
                <p className="text-muted-foreground">None of these have been categorised yet.</p>
              )}
            </div>

            <div className="flex-1 overflow-y-auto -mx-2 px-2 divide-y" data-testid="similar-list">
              {matches.map(({ transaction: t }) => {
                const category = t.categoryId ? categoriesById.get(t.categoryId) : undefined;
                const account = accountsById.get(t.accountId);
                return (
                  <div key={t.id} className="py-2 grid grid-cols-[5.5rem_1fr_auto] gap-x-3 gap-y-1 items-start text-sm">
                    <span className="font-mono text-xs text-muted-foreground pt-0.5">{formatDisplayDate(t.date)}</span>
                    <div className="min-w-0">
                      <p className="truncate" title={t.description}>{t.description}</p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        {category ? (
                          <Badge variant="outline" className="text-xs gap-1">
                            <CategoryDot color={category.color} className="h-2 w-2" />
                            {category.name}
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-xs">Uncategorised</Badge>
                        )}
                        {account && <span className="text-xs text-muted-foreground">{account.name}</span>}
                      </div>
                      {t.notes && (
                        <p className="text-xs text-muted-foreground mt-1 flex items-start gap-1">
                          <StickyNote className="h-3 w-3 mt-0.5 shrink-0" />
                          {t.notes}
                        </p>
                      )}
                    </div>
                    <span className={`font-mono text-right ${t.amount >= 0 ? 'text-success' : 'text-destructive'}`}>
                      {formatCurrency(t.amount, { signed: true })}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end">
              <Button variant="ghost" size="sm" onClick={onShowInList}>
                <Search className="h-3.5 w-3.5 mr-1.5" />
                Show in transaction list
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
