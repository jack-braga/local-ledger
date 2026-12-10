import { Bank } from '@/types/finance';

/** Supported bank CSV formats, in display order. Add a bank here and in `getBankColumnMapping`. */
export const BANK_OPTIONS: { value: Bank; label: string }[] = [
  { value: 'CBA', label: 'CBA — Savings/Everyday' },
  { value: 'CBA_CC', label: 'CBA — Credit Card' },
  { value: 'STGEORGE', label: 'St.George' },
  { value: 'OTHER', label: 'Other (auto-detect columns)' },
];

const SHORT_LABELS: Record<Bank, string> = {
  CBA: 'CBA',
  CBA_CC: 'CBA CC',
  STGEORGE: 'St.George',
  OTHER: 'Other',
};

export function bankLabel(bank: Bank): string {
  return SHORT_LABELS[bank] ?? bank;
}
