import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { CategorySelect } from '@/components/CategorySelect';
import { Account, Category, Transaction } from '@/types/finance';
import {
  TransactionFormKind as Kind,
  TransactionFormState as FormState,
  TransactionFormValues,
  toTransactionFormState as toFormState,
  validateTransactionForm,
} from '@/utils/transactionForm';

export type { TransactionFormValues };

interface TransactionFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The transaction to edit; null to add a new one. */
  transaction: Transaction | null;
  accounts: Account[];
  categories: Category[];
  onSubmit: (values: TransactionFormValues) => void;
}

export function TransactionFormDialog({
  open,
  onOpenChange,
  transaction,
  accounts,
  categories,
  onSubmit,
}: TransactionFormDialogProps) {
  const isEdit = transaction !== null;
  const [form, setForm] = useState<FormState>(() => toFormState(transaction, accounts[0]?.id ?? ''));
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});

  // Reset the form each time the dialog opens.
  useEffect(() => {
    if (open) {
      setForm(toFormState(transaction, accounts[0]?.id ?? ''));
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, transaction]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm(f => ({ ...f, [key]: value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const result = validateTransactionForm(form);
    if (result.errors) {
      setErrors(result.errors);
      return;
    }
    onSubmit(result.values);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{isEdit ? 'Edit Transaction' : 'Add Transaction'}</DialogTitle>
            <DialogDescription>{isEdit ? 'Update transaction details' : 'Add a transaction manually'}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Type</Label>
              <ToggleGroup
                type="single"
                value={form.kind}
                onValueChange={v => v && set('kind', v as Kind)}
                className="justify-start"
              >
                <ToggleGroupItem value="expense" aria-label="Expense" className="data-[state=on]:bg-destructive/10 data-[state=on]:text-destructive">
                  Expense
                </ToggleGroupItem>
                <ToggleGroupItem value="income" aria-label="Income" className="data-[state=on]:bg-success/10 data-[state=on]:text-success">
                  Income
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="txn-date">Date</Label>
                <Input id="txn-date" type="date" value={form.date} onChange={e => set('date', e.target.value)} aria-invalid={!!errors.date} />
                {errors.date && <p className="text-xs text-destructive">{errors.date}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="txn-amount">Amount</Label>
                <Input
                  id="txn-amount"
                  inputMode="decimal"
                  value={form.amount}
                  onChange={e => set('amount', e.target.value)}
                  placeholder="0.00"
                  aria-invalid={!!errors.amount}
                />
                {errors.amount && <p className="text-xs text-destructive">{errors.amount}</p>}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="txn-description">Description</Label>
              <Input
                id="txn-description"
                value={form.description}
                onChange={e => set('description', e.target.value)}
                placeholder="Transaction description"
                aria-invalid={!!errors.description}
              />
              {errors.description && <p className="text-xs text-destructive">{errors.description}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="txn-account">Account</Label>
              <Select value={form.accountId} onValueChange={v => set('accountId', v)}>
                <SelectTrigger id="txn-account" aria-invalid={!!errors.accountId}>
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map(account => (
                    <SelectItem key={account.id} value={account.id}>
                      {account.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.accountId && (
                <p className="text-xs text-destructive">
                  {accounts.length === 0 ? 'Create an account in Settings first' : errors.accountId}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="txn-category">Category</Label>
              <CategorySelect id="txn-category" value={form.categoryId} onChange={v => set('categoryId', v)} categories={categories} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="txn-notes">Notes</Label>
              <Textarea id="txn-notes" value={form.notes} onChange={e => set('notes', e.target.value)} rows={2} placeholder="Optional" />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">{isEdit ? 'Save Changes' : 'Add Transaction'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
