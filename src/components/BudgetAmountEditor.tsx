import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/format';

interface BudgetAmountEditorProps {
  categoryName: string;
  /** Current monthly budget, or undefined when none is set. */
  amount: number | undefined;
  /** Recent average monthly spend: pre-filled when no budget exists, offered as a one-click option otherwise. */
  suggestion?: number;
  onSave: (amount: number) => void;
  onRemove?: () => void;
  trigger: React.ReactNode;
}

/** Small popover to set, change or remove a category's monthly budget in place. */
export function BudgetAmountEditor({ categoryName, amount, suggestion, onSave, onRemove, trigger }: BudgetAmountEditorProps) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setValue(amount !== undefined ? String(amount) : suggestion ? String(suggestion) : '');
      setError(null);
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(value.replace(/[$,\s]/g, ''));
    if (!value.trim() || !Number.isFinite(n) || n <= 0) {
      setError('Enter an amount greater than 0');
      return;
    }
    onSave(Math.round(n * 100) / 100);
    setOpen(false);
  };

  const inputId = `budget-${categoryName.replace(/\W+/g, '-')}`;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="w-64" align="end">
        <form onSubmit={save} className="space-y-3" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor={inputId}>Monthly budget · {categoryName}</Label>
            <Input
              id={inputId}
              inputMode="decimal"
              autoFocus
              value={value}
              onChange={e => setValue(e.target.value)}
              placeholder="0.00"
              aria-invalid={!!error}
            />
            {error && <p className="text-xs text-destructive">{error}</p>}
            {suggestion !== undefined && suggestion > 0 && (
              <p className="text-xs text-muted-foreground flex items-center gap-1 flex-wrap">
                Your last 3 months averaged ~{formatCurrency(suggestion, { decimals: 0 })}/mo
                {amount !== undefined && suggestion !== amount && (
                  <button type="button" className="underline text-primary" onClick={() => setValue(String(suggestion))}>
                    use this
                  </button>
                )}
              </p>
            )}
          </div>
          <div className="flex justify-between gap-2">
            {onRemove && amount !== undefined ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive"
                onClick={() => {
                  onRemove();
                  setOpen(false);
                }}
              >
                Remove
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" size="sm">
              Save
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
