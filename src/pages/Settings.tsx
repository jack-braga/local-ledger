import { useMemo, useState } from 'react';
import { useFinance } from '@/contexts/FinanceContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Trash2, Download, Trash, Upload, Edit } from 'lucide-react';
import { Account, Bank } from '@/types/finance';
import { clearState } from '@/lib/db';
import { createId, isHexColor } from '@/lib/ids';
import { formatCurrency } from '@/lib/format';
import { BANK_OPTIONS } from '@/lib/banks';
import { toast } from '@/hooks/use-toast';
import { UI_PREFS_STORAGE_KEY } from '@/contexts/UIPreferencesContext';
import { InvalidStateError } from '@/state/appState';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';

const CURRENCIES = [
  { code: 'AUD', name: 'Australian Dollar' },
  { code: 'USD', name: 'US Dollar' },
  { code: 'EUR', name: 'Euro' },
  { code: 'GBP', name: 'British Pound' },
  { code: 'JPY', name: 'Japanese Yen' },
  { code: 'CAD', name: 'Canadian Dollar' },
  { code: 'CHF', name: 'Swiss Franc' },
  { code: 'CNY', name: 'Chinese Yuan' },
  { code: 'INR', name: 'Indian Rupee' },
  { code: 'NZD', name: 'New Zealand Dollar' },
];

export default function Settings() {
  const { state, dispatch, exportState, importState } = useFinance();
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [accountName, setAccountName] = useState('');
  const [accountColor, setAccountColor] = useState('#3b82f6');
  const [accountBank, setAccountBank] = useState<Bank>('OTHER');
  const [deletingAccount, setDeletingAccount] = useState<Account | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [selectedImportFile, setSelectedImportFile] = useState<File | null>(null);

  // Balance and count per account in one pass.
  const accountStats = useMemo(() => {
    const stats = new Map<string, { balance: number; count: number }>();
    for (const t of state.transactions) {
      const s = stats.get(t.accountId) ?? { balance: 0, count: 0 };
      s.balance += t.amount;
      s.count++;
      stats.set(t.accountId, s);
    }
    return stats;
  }, [state.transactions]);

  const openCreateAccount = () => {
    setEditingAccount(null);
    setAccountName('');
    setAccountColor('#3b82f6');
    setAccountBank('OTHER');
    setAccountDialogOpen(true);
  };

  const openEditAccount = (account: Account) => {
    setEditingAccount(account);
    setAccountName(account.name);
    setAccountColor(isHexColor(account.color) ? account.color : '#3b82f6');
    setAccountBank(account.bankId ?? 'OTHER');
    setAccountDialogOpen(true);
  };

  const handleSaveAccount = () => {
    const name = accountName.trim();
    if (!name) {
      toast({ title: 'Account name is required', variant: 'destructive' });
      return;
    }
    if (editingAccount) {
      dispatch({ type: 'UPDATE_ACCOUNT', id: editingAccount.id, updates: { name, color: accountColor, bankId: accountBank } });
    } else {
      dispatch({ type: 'ADD_ACCOUNT', account: { id: createId('acc'), name, color: accountColor, bankId: accountBank } });
    }
    setAccountDialogOpen(false);
  };

  const confirmDeleteAccount = () => {
    if (!deletingAccount) return;
    dispatch({ type: 'DELETE_ACCOUNT', id: deletingAccount.id });
    toast({ title: 'Account deleted', description: deletingAccount.name });
    setDeletingAccount(null);
  };

  const handleCurrencyChange = (currency: string) => {
    dispatch({ type: 'UPDATE_CURRENCY', currency });
  };

  const handleImportJSON = async (file: File) => {
    try {
      const warnings = await importState(file);
      toast({
        title: 'Data imported',
        description: warnings.length ? `Imported with repairs: ${warnings.join(' ')}` : 'Your backup has been restored.',
      });
    } catch (error) {
      console.error('Import error:', error);
      toast({
        title: 'Import failed',
        description: error instanceof InvalidStateError ? error.message : 'Could not read that file. Nothing was changed.',
        variant: 'destructive',
      });
    } finally {
      setImportDialogOpen(false);
      setSelectedImportFile(null);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset the input so the same file can be selected again
    e.target.value = '';
    if (!file) return;
    if (file.type === 'application/json' || file.name.toLowerCase().endsWith('.json')) {
      setSelectedImportFile(file);
      setImportDialogOpen(true);
    } else {
      toast({ title: 'Please select a JSON file', variant: 'destructive' });
    }
  };

  const handleClearAllData = async () => {
    await clearState();
    localStorage.removeItem(UI_PREFS_STORAGE_KEY);
    dispatch({ type: 'RESET_STATE' });
    window.location.reload();
  };

  const deletingCount = deletingAccount ? accountStats.get(deletingAccount.id)?.count ?? 0 : 0;

  return (
    <div className="p-4 md:p-8 space-y-6 md:space-y-8">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold">Settings & Accounts</h1>
        <p className="text-muted-foreground mt-1 text-sm md:text-base">Manage your application settings and accounts</p>
      </div>

      {/* Accounts Section */}
      <Card>
        <CardHeader className="p-4 md:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <CardTitle>Accounts</CardTitle>
              <CardDescription>Manage your bank accounts</CardDescription>
            </div>
            <Button
              onClick={openCreateAccount}
              className={`w-full sm:w-auto ${state.accounts.length === 0 ? 'motion-safe:animate-wiggle' : ''}`}
            >
              <Plus className="h-4 w-4 mr-2" />
              Add Account
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {state.accounts.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground">
              No accounts yet. Create one to get started.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {state.accounts.map(account => {
                const { balance, count } = accountStats.get(account.id) ?? { balance: 0, count: 0 };
                return (
                  <Card key={account.id} className="relative group">
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-4 w-4 rounded-full shrink-0" style={{ backgroundColor: account.color }} />
                          <CardTitle className="text-lg truncate">{account.name}</CardTitle>
                        </div>
                        <div className="flex md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity">
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditAccount(account)} aria-label={`Edit ${account.name}`}>
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setDeletingAccount(account)} aria-label={`Delete ${account.name}`}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div>
                        <p className="text-xs text-muted-foreground">Net of transactions</p>
                        <p className={`text-2xl font-bold font-mono ${balance >= 0 ? 'text-success' : 'text-destructive'}`}>
                          {formatCurrency(balance)}
                        </p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {count} transaction{count !== 1 ? 's' : ''}
                        {account.bankId && account.bankId !== 'OTHER' ? ` · ${BANK_OPTIONS.find(b => b.value === account.bankId)?.label}` : ''}
                      </p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Account create/edit dialog */}
      <Dialog open={accountDialogOpen} onOpenChange={setAccountDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingAccount ? 'Edit Account' : 'Create New Account'}</DialogTitle>
            <DialogDescription className="sr-only">Account name, bank CSV format and colour</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="account-name">Account Name</Label>
              <Input id="account-name" value={accountName} onChange={e => setAccountName(e.target.value)} placeholder="e.g., CBA Everyday" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-bank">Bank</Label>
              <Select value={accountBank} onValueChange={value => setAccountBank(value as Bank)}>
                <SelectTrigger id="account-bank">
                  <SelectValue placeholder="Select bank" />
                </SelectTrigger>
                <SelectContent>
                  {BANK_OPTIONS.map(b => (
                    <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">This determines the CSV format when importing transactions</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-color">Color</Label>
              <div className="flex gap-2">
                <input
                  id="account-color"
                  type="color"
                  value={accountColor}
                  onChange={e => setAccountColor(e.target.value)}
                  className="h-10 w-20 rounded border border-input cursor-pointer"
                />
                <Input value={accountColor} onChange={e => setAccountColor(e.target.value)} placeholder="#3b82f6" className="flex-1 font-mono" aria-label="Color hex value" />
              </div>
            </div>
            <Button onClick={handleSaveAccount} className="w-full">
              {editingAccount ? 'Save Changes' : 'Create Account'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete account confirmation */}
      <AlertDialog open={deletingAccount !== null} onOpenChange={open => !open && setDeletingAccount(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deletingAccount?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingCount > 0
                ? `This also deletes its ${deletingCount} transaction${deletingCount !== 1 ? 's' : ''}. Export a backup first if you might need them.`
                : 'This account has no transactions.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteAccount} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Currency Section */}
      <Card>
        <CardHeader>
          <CardTitle>Currency</CardTitle>
          <CardDescription>Set your default currency</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            <Label>Default Currency</Label>
            <Select value={state.currency || 'AUD'} onValueChange={handleCurrencyChange}>
              <SelectTrigger className="w-full max-w-xs">
                <SelectValue placeholder="Select currency" />
              </SelectTrigger>
              <SelectContent>
                {CURRENCIES.map(currency => (
                  <SelectItem key={currency.code} value={currency.code}>
                    {currency.code} - {currency.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              This will be used as the default currency for new transactions
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Import/Export Section */}
      <Card>
        <CardHeader>
          <CardTitle>Import / Export Data</CardTitle>
          <CardDescription>Import or export your data as a JSON file</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div>
              <h4 className="font-semibold mb-2">Export Data</h4>
              <p className="text-sm text-muted-foreground mb-4">
                Download all your transactions, accounts, categories, and settings as a JSON file for backup or migration.
              </p>
              <Button onClick={exportState} variant="outline">
                <Download className="h-4 w-4 mr-2" />
                Export to JSON
              </Button>
            </div>
            
            <div className="border-t pt-4">
              <h4 className="font-semibold mb-2">Import Data</h4>
              <p className="text-sm text-muted-foreground mb-4">
                Import data from a JSON file. This will <strong className="text-destructive">overwrite all existing data</strong> with the contents of the JSON file.
              </p>
              <div className="space-y-2">
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileSelect}
                  className="hidden"
                  id="json-import-input"
                />
                <Button 
                  variant="outline" 
                  onClick={() => document.getElementById('json-import-input')?.click()}
                >
                  <Upload className="h-4 w-4 mr-2" />
                  Import from JSON
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Import Confirmation Dialog */}
      <AlertDialog open={importDialogOpen} onOpenChange={(open) => {
        setImportDialogOpen(open);
        if (!open) {
          setSelectedImportFile(null);
        }
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div>
              This action will <strong className="text-destructive">permanently overwrite all your current data</strong> with the contents of the JSON file. This includes:
              <ul className="list-disc list-inside mt-2 space-y-1">
                <li>All transactions</li>
                <li>All accounts</li>
                <li>All categories</li>
                <li>All category rules</li>
                <li>All settings</li>
              </ul>
              <p className="mt-2 font-semibold">This action cannot be undone.</p>
              <p className="mt-2">Make sure you have exported your current data before proceeding.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => selectedImportFile && handleImportJSON(selectedImportFile)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Yes, import and overwrite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Clear LocalStorage Section */}
      <Card className="border-destructive">
        <CardHeader>
          <CardTitle className="text-destructive">Danger Zone</CardTitle>
          <CardDescription>Irreversible and destructive actions</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div>
              <h4 className="font-semibold mb-1">Clear All Data</h4>
              <p className="text-sm text-muted-foreground mb-4">
                This will permanently delete all your transactions, accounts, categories, rules, budgets and settings from this browser. This action cannot be undone.
              </p>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive">
                    <Trash className="h-4 w-4 mr-2" />
                    Clear all data
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                    <AlertDialogDescription asChild>
                      <div>
                      This action cannot be undone. This will permanently delete all your data including:
                      <ul className="list-disc list-inside mt-2 space-y-1">
                        <li>All transactions</li>
                        <li>All accounts</li>
                        <li>All categories</li>
                        <li>All category rules</li>
                        <li>All settings</li>
                      </ul>
                      Make sure you have exported your data before proceeding.
                      </div>
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={handleClearAllData} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                      Yes, clear all data
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

