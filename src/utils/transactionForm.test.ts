import { describe, expect, it } from 'vitest';
import { isoDate, makeTransaction } from '@/test/factories';
import { toTransactionFormState, TransactionFormState, validateTransactionForm } from './transactionForm';

const validForm = (overrides: Partial<TransactionFormState> = {}): TransactionFormState => ({
  date: '2025-01-31',
  description: 'Coffee',
  kind: 'expense',
  amount: '4.50',
  accountId: 'acc-1',
  categoryId: 'cat-1',
  notes: '',
  ...overrides,
});

describe('toTransactionFormState', () => {
  it('a new transaction starts blank, as an expense dated today (injected now, local time)', () => {
    // 13:30Z on 31 Jan is already 1 Feb in Sydney.
    expect(toTransactionFormState(null, 'acc-default', new Date('2025-01-31T13:30:00.000Z'))).toEqual({
      date: '2025-02-01',
      description: '',
      kind: 'expense',
      amount: '',
      accountId: 'acc-default',
      categoryId: null,
      notes: '',
    });
  });

  it('pre-fills an expense with an unsigned amount and its local civil date', () => {
    const t = makeTransaction({
      day: '2025-01-31',
      description: 'WOOLWORTHS',
      amount: -1234.5,
      accountId: 'acc-2',
      categoryId: 'cat-9',
      notes: 'big shop',
    });
    expect(toTransactionFormState(t, 'acc-default')).toEqual({
      date: '2025-01-31',
      description: 'WOOLWORTHS',
      kind: 'expense',
      amount: '1234.5',
      accountId: 'acc-2',
      categoryId: 'cat-9',
      notes: 'big shop',
    });
  });

  it('pre-fills income', () => {
    const state = toTransactionFormState(makeTransaction({ amount: 212.62 }), 'x');
    expect(state.kind).toBe('income');
    expect(state.amount).toBe('212.62');
    expect(state.notes).toBe('');
  });

  it('edit → save without changes keeps the stored date and amount exactly (no day shift)', () => {
    const t = makeTransaction({ day: '2025-01-31', amount: -5.26, notes: 'n' });
    const result = validateTransactionForm(toTransactionFormState(t, 'x'));
    expect(result.values).toEqual({
      date: t.date,
      description: t.description,
      amount: -5.26,
      accountId: t.accountId,
      categoryId: t.categoryId,
      notes: 'n',
    });
  });
});

describe('validateTransactionForm', () => {
  it('returns signed values and the stored ISO date for a valid expense', () => {
    expect(validateTransactionForm(validForm())).toEqual({
      values: {
        date: isoDate('2025-01-31'),
        description: 'Coffee',
        amount: -4.5,
        accountId: 'acc-1',
        categoryId: 'cat-1',
        notes: undefined,
      },
    });
  });

  it('income stays positive', () => {
    expect(validateTransactionForm(validForm({ kind: 'income', amount: '100' })).values?.amount).toBe(100);
  });

  it.each([
    ['$1,234.5', -1234.5],
    [' 1 234.50 ', -1234.5],
    ['4.555', -4.56],
    ['4.554', -4.55],
    ['0.01', -0.01],
    ['10', -10],
  ])('amount %j → %s', (amount, expected) => {
    expect(validateTransactionForm(validForm({ amount })).values?.amount).toBe(expected);
  });

  it.each(['', '   ', '0', '0.00', '-5', 'abc', '1.2.3', '$', 'Infinity'])('rejects amount %j', amount => {
    const result = validateTransactionForm(validForm({ amount }));
    expect(result.values).toBeUndefined();
    expect(result.errors).toEqual({ amount: 'Enter an amount greater than 0' });
  });

  it.each(['', '   '])('requires a description (%j)', description => {
    expect(validateTransactionForm(validForm({ description })).errors).toEqual({ description: 'Description is required' });
  });

  it.each(['', '31/01/2025', '2025-02-30', 'garbage'])('rejects date %j', date => {
    expect(validateTransactionForm(validForm({ date })).errors).toEqual({ date: 'Enter a valid date' });
  });

  it('requires an account', () => {
    expect(validateTransactionForm(validForm({ accountId: '' })).errors).toEqual({ accountId: 'Choose an account' });
  });

  it('reports every invalid field at once', () => {
    const result = validateTransactionForm(validForm({ date: '', description: '', amount: '', accountId: '' }));
    expect(Object.keys(result.errors ?? {}).sort()).toEqual(['accountId', 'amount', 'date', 'description']);
  });

  it('trims description and notes; blank notes become undefined', () => {
    expect(validateTransactionForm(validForm({ description: '  Coffee  ', notes: '  oat flat white ' })).values).toMatchObject({
      description: 'Coffee',
      notes: 'oat flat white',
    });
    expect(validateTransactionForm(validForm({ notes: '   ' })).values?.notes).toBeUndefined();
  });

  it('allows a null category', () => {
    expect(validateTransactionForm(validForm({ categoryId: null })).values?.categoryId).toBeNull();
  });
});
