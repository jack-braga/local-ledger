export type TransactionType = 'INCOME' | 'EXPENSE';
export type RuleTargetType = TransactionType | 'ALL';

export type Bank = 'CBA' | 'CBA_CC' | 'STGEORGE' | 'OTHER';

export interface Transaction {
  id: string;
  date: string; // ISO date string
  description: string;
  amount: number; // Positive = income, negative = expense
  currency: string;
  categoryId: string | null;
  accountId: string;
  isManualEntry: boolean;
  notes?: string;
  originalData?: Record<string, string>; // Raw CSV row for debugging
}

export interface Account {
  id: string;
  name: string;
  color: string;
  institution?: string;
  bankId?: Bank; // Bank identifier for CSV parsing
}

export interface Category {
  id: string;
  name: string;
  color?: string;
  icon?: string;
}

export interface CategoryRule {
  id: string;
  matchType: 'contains' | 'regex';
  pattern: string;
  categoryId: string;
  targetType: RuleTargetType;
  caseSensitive?: boolean;
}

export interface CategoryBudget {
  categoryId: string;
  monthlyAmount: number;
  rolloverEnabled: boolean;
}

export type BudgetStatusLevel = 'under' | 'warning' | 'danger' | 'over';

export interface BudgetStatus {
  categoryId: string;
  budgeted: number;
  spent: number;
  remaining: number;
  rolloverAmount: number;
  effectiveBudget: number;
  percentUsed: number;
  status: BudgetStatusLevel;
}

export interface RecurringExpense {
  description: string;
  averageAmount: number;
  frequency: number;
  occurrenceCount: number;
  categoryId: string | null;
  lastDate: string;
}

export interface AppState {
  transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  rules: CategoryRule[];
  budgets: CategoryBudget[];
  currency: string;
  version: string;
  lastModified: string;
}

export interface CSVColumnMapping {
  dateColumn: string | null;
  descriptionColumn: string | null;
  amountColumn: string | null;
  debitColumn: string | null;
  creditColumn: string | null;
  balanceColumn: string | null;
}

export interface ImportedTransaction {
  date: string;
  description: string;
  amount: number;
  rawData: Record<string, string>;
}

export interface DuplicateMatch {
  existingTransaction: Transaction;
  newTransaction: ImportedTransaction;
  confidence: number;
}

export interface PotentialDuplicate {
  existingTransaction: Transaction;
  newTransaction: ImportedTransaction;
  newTransactionIndex: number;
}
