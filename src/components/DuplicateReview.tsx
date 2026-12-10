import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { PotentialDuplicate } from '@/types/finance';
import type { DuplicateDecision } from '@/utils/csvParser';
import { formatDisplayDate } from '@/lib/dates';
import { formatCurrency } from '@/lib/format';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

export type { DuplicateDecision };

interface DuplicateReviewProps {
  duplicate: PotentialDuplicate;
  position: number;
  total: number;
  categoryName?: string;
  onDecide: (decision: DuplicateDecision) => void;
  /** Resolve this and every remaining duplicate as "keep existing". */
  onSkipAll: () => void;
}

function Amount({ value }: { value: number }) {
  return (
    <div className={`font-mono font-semibold ${value >= 0 ? 'text-success' : 'text-destructive'}`}>
      {formatCurrency(value, { signed: true })}
    </div>
  );
}

/** Side-by-side comparison of a stored transaction and a likely-duplicate CSV row. */
export function DuplicateReview({ duplicate, position, total, categoryName, onDecide, onSkipAll }: DuplicateReviewProps) {
  const { existingTransaction: existing, newTransaction: incoming } = duplicate;
  const remaining = total - position + 1;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          This row looks like a transaction you already have. Choose how to handle it.
        </p>
        <Badge variant="secondary" className="shrink-0">
          {position} of {total}
        </Badge>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-primary" />
            <h3 className="font-semibold">Existing</h3>
          </div>
          <div className="space-y-3 p-4 border rounded-lg bg-muted/50">
            <Field label="Date"><span className="font-mono text-sm">{formatDisplayDate(existing.date)}</span></Field>
            <Field label="Description"><span className="text-sm break-words">{existing.description}</span></Field>
            <Field label="Amount"><Amount value={existing.amount} /></Field>
            <Separator />
            <Field label="Category">
              <Badge variant="outline" className="text-xs">{categoryName ?? 'Uncategorized'}</Badge>
            </Field>
            {existing.notes && (
              <Field label="Notes"><span className="text-sm text-muted-foreground">{existing.notes}</span></Field>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-5 w-5 text-accent" />
            <h3 className="font-semibold">New from CSV</h3>
          </div>
          <div className="space-y-3 p-4 border rounded-lg border-accent/50">
            <Field label="Date"><span className="font-mono text-sm">{formatDisplayDate(incoming.date)}</span></Field>
            <Field label="Description"><span className="text-sm break-words">{incoming.description}</span></Field>
            <Field label="Amount"><Amount value={incoming.amount} /></Field>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Button onClick={() => onDecide('merge')} className="w-full h-auto py-2 flex-col sm:flex-row">
          Merge &amp; update
          <span className="sm:ml-2 text-xs opacity-70">(take date/description from CSV, keep category &amp; notes)</span>
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => onDecide('keep')}>
            Keep existing
          </Button>
          <Button variant="outline" onClick={() => onDecide('add')}>
            Add as new
          </Button>
        </div>
        {remaining > 1 && (
          <Button variant="ghost" size="sm" onClick={onSkipAll} className="text-muted-foreground">
            Keep existing for all {remaining} remaining
          </Button>
        )}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground mb-1">{label}</div>
      {children}
    </div>
  );
}
