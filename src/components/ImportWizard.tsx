import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Upload, FileText } from 'lucide-react';
import { useFinance } from '@/contexts/FinanceContext';
import { Account, Bank, ImportedTransaction, PotentialDuplicate } from '@/types/finance';
import {
  buildTransactions,
  DuplicateDecision,
  findPotentialDuplicates,
  getBankColumnMapping,
  isCsvFile,
  isMappingUsable,
  parseCsvText,
  planImport,
  readCsvHeaders,
} from '@/utils/csvParser';
import { DuplicateReview } from '@/components/DuplicateReview';
import { toast } from '@/hooks/use-toast';
import { showUndoToast } from '@/lib/undoToast';
import { createId, randomHexColor } from '@/lib/ids';
import { BANK_OPTIONS, bankLabel } from '@/lib/banks';

interface ImportWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Step = 'upload' | 'account' | 'processing' | 'review';

interface PendingImport {
  accountId: string;
  /** Created only when the import is committed, so a failed/cancelled import leaves no empty account behind. */
  newAccount: Account | null;
  rows: ImportedTransaction[];
  skippedRows: number;
  duplicates: PotentialDuplicate[];
}

const NEW_ACCOUNT = 'new';

/**
 * CSV import: pick file → pick/create account → parse → review likely
 * duplicates one by one → commit everything in one go. Nothing is written to
 * state until the final step, so closing the dialog at any point is a clean cancel.
 */
export function ImportWizard({ open, onOpenChange }: ImportWizardProps) {
  const { state, dispatch } = useFinance();
  const [file, setFile] = useState<File | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [newAccountName, setNewAccountName] = useState('');
  const [newAccountBank, setNewAccountBank] = useState<Bank>('OTHER');
  const [step, setStep] = useState<Step>('upload');
  const [pending, setPending] = useState<PendingImport | null>(null);
  const [decisions, setDecisions] = useState<DuplicateDecision[]>([]);

  const reset = () => {
    setFile(null);
    setSelectedAccountId('');
    setNewAccountName('');
    setNewAccountBank('OTHER');
    setStep('upload');
    setPending(null);
    setDecisions([]);
  };

  const close = () => {
    onOpenChange(false);
    reset();
  };

  const fail = (title: string, description: string) => {
    toast({ title, description, variant: 'destructive' });
    setStep('account');
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file
    if (!selected) return;
    if (!isCsvFile(selected)) {
      toast({ title: 'Invalid file type', description: 'Please select a .csv file.', variant: 'destructive' });
      return;
    }
    setFile(selected);
    setStep('account');
  };

  const handleImport = async () => {
    if (!file) return;
    const isNew = selectedAccountId === NEW_ACCOUNT;
    if (!selectedAccountId || (isNew && !newAccountName.trim())) {
      toast({
        title: 'Account required',
        description: isNew ? 'Enter a name for the new account.' : 'Please select or create an account.',
        variant: 'destructive',
      });
      return;
    }

    const existingAccount = state.accounts.find(a => a.id === selectedAccountId);
    const newAccount: Account | null = isNew
      ? { id: createId('acc'), name: newAccountName.trim(), color: randomHexColor(), bankId: newAccountBank }
      : null;
    const account = newAccount ?? existingAccount;
    if (!account) return;
    const bankId = account.bankId ?? 'OTHER';

    setStep('processing');
    try {
      const text = await file.text();
      const headers = readCsvHeaders(text);
      const mapping = getBankColumnMapping(bankId, headers);
      if (!isMappingUsable(mapping)) {
        fail(
          'CSV format not recognised',
          bankId === 'OTHER'
            ? `Couldn't find date, description and amount columns. Found: ${headers.slice(0, 8).join(', ') || 'no headers'}.`
            : `This file doesn't match the ${bankLabel(bankId)} format. Check the account's bank in Settings.`,
        );
        return;
      }

      const { transactions: rows, skippedRows } = parseCsvText(text, mapping);
      if (rows.length === 0) {
        fail(
          'No transactions found',
          skippedRows > 0
            ? `${skippedRows} row(s) couldn't be read — check the date and amount columns.`
            : 'The file is empty.',
        );
        return;
      }

      const duplicates = newAccount ? [] : findPotentialDuplicates(state.transactions, rows, account.id);
      const next: PendingImport = { accountId: account.id, newAccount, rows, skippedRows, duplicates };
      if (duplicates.length > 0) {
        setPending(next);
        setDecisions([]);
        setStep('review');
      } else {
        commit(next, []);
      }
    } catch (error) {
      console.error('Import error:', error);
      fail('Import failed', error instanceof Error ? error.message : 'An error occurred during import.');
    }
  };

  const commit = (plan: PendingImport, finalDecisions: DuplicateDecision[]) => {
    const { skipIndices, merges, keptCount } = planImport(plan.duplicates, finalDecisions);
    const transactions = buildTransactions(plan.rows, {
      accountId: plan.accountId,
      currency: state.currency,
      rules: state.rules,
      skipIndices,
    });

    if (plan.newAccount) dispatch({ type: 'ADD_ACCOUNT', account: plan.newAccount });
    merges.forEach(m => dispatch({ type: 'MERGE_TRANSACTION', id: m.id, csvData: m.csvData }));
    dispatch({ type: 'ADD_TRANSACTIONS', transactions });

    const categorised = transactions.filter(t => t.categoryId).length;
    const details = [
      `${transactions.length} added (${categorised} auto-categorised)`,
      merges.length ? `${merges.length} merged` : '',
      keptCount ? `${keptCount} duplicate(s) skipped` : '',
      plan.skippedRows ? `${plan.skippedRows} unreadable row(s) ignored` : '',
    ].filter(Boolean);

    const ids = transactions.map(t => t.id);
    showUndoToast('Import complete', details.join(' · '), () => {
      dispatch({ type: 'DELETE_TRANSACTIONS', ids });
    });
    close();
  };

  const decide = (decision: DuplicateDecision) => {
    if (!pending) return;
    const next = [...decisions, decision];
    if (next.length >= pending.duplicates.length) commit(pending, next);
    else setDecisions(next);
  };

  const skipAllRemaining = () => {
    if (!pending) return;
    const next = [...decisions];
    while (next.length < pending.duplicates.length) next.push('keep');
    commit(pending, next);
  };

  const currentDuplicate = pending?.duplicates[decisions.length];
  const currentCategory = currentDuplicate?.existingTransaction.categoryId
    ? state.categories.find(c => c.id === currentDuplicate.existingTransaction.categoryId)?.name
    : undefined;

  return (
    <Dialog open={open} onOpenChange={o => (o ? onOpenChange(true) : close())}>
      <DialogContent className={step === 'review' ? 'sm:max-w-3xl' : 'sm:max-w-md'}>
        <DialogHeader>
          <DialogTitle>{step === 'review' ? 'Possible duplicate' : 'Import CSV'}</DialogTitle>
          <DialogDescription className="sr-only">
            Import transactions from a bank CSV export.
          </DialogDescription>
        </DialogHeader>

        {step === 'upload' && (
          <div className="border-2 border-dashed border-border rounded-lg p-8 text-center hover:border-accent transition-colors">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileSelect}
              className="hidden"
              id="csv-upload"
              data-testid="csv-upload"
            />
            <label htmlFor="csv-upload" className="cursor-pointer">
              <Upload className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
              <p className="text-sm font-medium mb-1">Click to upload CSV</p>
              <p className="text-xs text-muted-foreground">
                The CSV format is chosen from the selected account's bank
              </p>
            </label>
          </div>
        )}

        {step === 'account' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 p-3 bg-muted rounded-lg">
              <FileText className="h-5 w-5 text-accent" />
              <span className="text-sm truncate">{file?.name}</span>
            </div>

            <div className="space-y-2">
              <Label htmlFor="import-account">Account</Label>
              <Select value={selectedAccountId} onValueChange={setSelectedAccountId}>
                <SelectTrigger id="import-account">
                  <SelectValue placeholder="Choose an account" />
                </SelectTrigger>
                <SelectContent>
                  {state.accounts.map(account => (
                    <SelectItem key={account.id} value={account.id}>
                      <div className="flex items-center gap-2">
                        <div className="h-3 w-3 rounded-full" style={{ backgroundColor: account.color }} />
                        <span>{account.name}</span>
                        {account.bankId && account.bankId !== 'OTHER' && (
                          <span className="text-xs text-muted-foreground">({bankLabel(account.bankId)})</span>
                        )}
                      </div>
                    </SelectItem>
                  ))}
                  <SelectItem value={NEW_ACCOUNT}>+ Create new account</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {selectedAccountId === NEW_ACCOUNT && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="import-new-account-name">New account name</Label>
                  <Input
                    id="import-new-account-name"
                    value={newAccountName}
                    onChange={e => setNewAccountName(e.target.value)}
                    placeholder="e.g., CBA Everyday"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="import-new-account-bank">Bank</Label>
                  <Select value={newAccountBank} onValueChange={value => setNewAccountBank(value as Bank)}>
                    <SelectTrigger id="import-new-account-bank">
                      <SelectValue placeholder="Select bank" />
                    </SelectTrigger>
                    <SelectContent>
                      {BANK_OPTIONS.map(b => (
                        <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">This determines the CSV format for this account</p>
                </div>
              </>
            )}

            <div className="flex gap-2 pt-4">
              <Button variant="outline" onClick={() => setStep('upload')} className="flex-1">
                Back
              </Button>
              <Button onClick={handleImport} className="flex-1">
                Import
              </Button>
            </div>
          </div>
        )}

        {step === 'processing' && (
          <div className="py-8 text-center space-y-4" role="status">
            <div className="animate-spin mx-auto h-12 w-12 border-4 border-primary border-t-transparent rounded-full" />
            <p className="text-sm text-muted-foreground">Processing CSV…</p>
          </div>
        )}

        {step === 'review' && pending && currentDuplicate && (
          <DuplicateReview
            key={decisions.length}
            duplicate={currentDuplicate}
            position={decisions.length + 1}
            total={pending.duplicates.length}
            categoryName={currentCategory}
            onDecide={decide}
            onSkipAll={skipAllRemaining}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
