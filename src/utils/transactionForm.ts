import { Transaction } from '@/types/finance';
import { dateInputValueToIso, todayInputValue, toDateInputValue } from '@/lib/dates';

/**
 * Pure logic behind the add/edit transaction dialog. The form works with an
 * Expense/Income toggle plus an unsigned amount (so users never have to type a
 * minus sign); `validateTransactionForm` converts back to the signed amount and
 * stored ISO date.
 */

export interface TransactionFormValues {
  date: string; // stored ISO
  description: string;
  amount: number; // signed: negative = expense
  accountId: string;
  categoryId: string | null;
  notes?: string;
}

export type TransactionFormKind = 'expense' | 'income';

export interface TransactionFormState {
  date: string; // yyyy-MM-dd
  description: string;
  kind: TransactionFormKind;
  amount: string; // unsigned, as typed
  accountId: string;
  categoryId: string | null;
  notes: string;
}

/** Initial form state: blank for a new transaction, or pre-filled from an existing one (in local time). */
export function toTransactionFormState(
  transaction: Transaction | null,
  defaultAccountId: string,
  now: Date = new Date(),
): TransactionFormState {
  if (!transaction) {
    return {
      date: todayInputValue(now),
      description: '',
      kind: 'expense',
      amount: '',
      accountId: defaultAccountId,
      categoryId: null,
      notes: '',
    };
  }
  return {
    date: toDateInputValue(transaction.date),
    description: transaction.description,
    kind: transaction.amount < 0 ? 'expense' : 'income',
    amount: String(Math.abs(transaction.amount)),
    accountId: transaction.accountId,
    categoryId: transaction.categoryId,
    notes: transaction.notes ?? '',
  };
}

/** Validate the form; returns either the values to save or field errors. */
export function validateTransactionForm(
  form: TransactionFormState,
): { values: TransactionFormValues; errors?: undefined } | { values?: undefined; errors: Partial<Record<keyof TransactionFormState, string>> } {
  const errors: Partial<Record<keyof TransactionFormState, string>> = {};
  const date = dateInputValueToIso(form.date);
  if (!date) errors.date = 'Enter a valid date';
  if (!form.description.trim()) errors.description = 'Description is required';
  const amount = Number(form.amount.replace(/[$,\s]/g, ''));
  if (!form.amount.trim() || !Number.isFinite(amount) || amount <= 0) errors.amount = 'Enter an amount greater than 0';
  if (!form.accountId) errors.accountId = 'Choose an account';
  if (Object.keys(errors).length > 0) return { errors };
  const magnitude = Math.round(Math.abs(amount) * 100) / 100;
  return {
    values: {
      date: date!,
      description: form.description.trim(),
      amount: form.kind === 'expense' ? -magnitude : magnitude,
      accountId: form.accountId,
      categoryId: form.categoryId,
      notes: form.notes.trim() || undefined,
    },
  };
}
