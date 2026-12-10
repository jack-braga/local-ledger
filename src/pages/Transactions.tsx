import { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { Virtuoso } from 'react-virtuoso';
import { useFinance } from '@/contexts/FinanceContext';
import { useUIPreferences } from '@/contexts/UIPreferencesContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Search, Plus, Trash2, Upload, X } from 'lucide-react';
import { Transaction } from '@/types/finance';
import { ImportWizard } from '@/components/ImportWizard';
import { TransactionFiltersComponent } from '@/components/TransactionFilters';
import { TransactionRow } from '@/components/TransactionRow';
import { TransactionFormDialog, TransactionFormValues } from '@/components/TransactionFormDialog';
import { CategorySelect } from '@/components/CategorySelect';
import { SimilarTransactionsDialog } from '@/components/SimilarTransactionsDialog';
import { buildSimilarityIndex, findSimilarTransactions, merchantKey, suggestCategory } from '@/utils/similarTransactions';
import { Category } from '@/types/finance';
import { showUndoToast } from '@/lib/undoToast';
import { toast } from '@/hooks/use-toast';
import { createId } from '@/lib/ids';
import { formatCurrency } from '@/lib/format';
import {
  TransactionFilters,
  applyTransactionFilters,
  searchTransactions,
  sortByDateDesc,
} from '@/utils/transactionFilters';

// Column widths: minmax(minimum, relative share).
const GRID_TEMPLATE_COLUMNS = [
  'minmax(50px, 0.25fr)',
  'minmax(100px, 0.5fr)',
  'minmax(150px, 3fr)',
  'minmax(120px, 1fr)',
  'minmax(80px, 0.5fr)',
  'minmax(220px, 1.4fr)', // category: room for a suggestion chip + the dropdown
  'minmax(100px, 0.75fr)',
  'minmax(50px, 0.5fr)',
].join(' ');

const SCROLLBAR_WIDTH = 17;
// Stable object so memoised rows don't re-render on every parent render.
const ROW_STYLE = { paddingRight: SCROLLBAR_WIDTH } as const;
const HEADER_CELL = 'px-4 flex items-center font-medium text-muted-foreground';

export default function Transactions() {
  const { state, dispatch } = useFinance();
  const { isCompressed, setIsCompressed, filters, setFilters } = useUIPreferences();
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [bulkCategorizeOpen, setBulkCategorizeOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [rawSelectedIds, setRawSelectedIds] = useState<Set<string>>(new Set());
  const [bulkCategoryId, setBulkCategoryId] = useState<string | null>(null);
  const [similarFor, setSimilarFor] = useState<Transaction | null>(null);

  // Typing stays responsive; filtering runs on the deferred value.
  const deferredSearch = useDeferredValue(search);

  const accountsMap = useMemo(() => new Map(state.accounts.map(a => [a.id, a])), [state.accounts]);
  const categoriesMap = useMemo(() => new Map(state.categories.map(c => [c.id, c])), [state.categories]);

  const filteredTransactions = useMemo(() => {
    // applyTransactionFilters always returns a fresh array, so sorting in place is safe.
    const filtered = searchTransactions(applyTransactionFilters(state.transactions, filters), deferredSearch, categoriesMap);
    return sortByDateDesc(filtered);
  }, [state.transactions, filters, deferredSearch, categoriesMap]);

  // "What was this?" support: index descriptions once per data change.
  const similarityIndex = useMemo(() => buildSimilarityIndex(state.transactions), [state.transactions]);
  // Per-row category suggestions for uncategorised rows, computed lazily as rows
  // scroll into view and cached (stable objects keep memoised rows from re-rendering).
  // Deps are intentionally the inputs of the cached values: a new index or category map starts a fresh cache.
  const suggestionCache = useMemo(
    () => new Map<string, Category | undefined>(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [similarityIndex, categoriesMap],
  );
  const getSuggestion = (transaction: Transaction): Category | undefined => {
    if (transaction.categoryId) return undefined;
    if (!suggestionCache.has(transaction.id)) {
      const suggestion = suggestCategory(findSimilarTransactions(similarityIndex, transaction, { minScore: 0.6, limit: 25 }));
      suggestionCache.set(transaction.id, suggestion ? categoriesMap.get(suggestion.categoryId) : undefined);
    }
    return suggestionCache.get(transaction.id);
  };
  const similarMatches = useMemo(
    () => (similarFor ? findSimilarTransactions(similarityIndex, similarFor) : []),
    [similarFor, similarityIndex],
  );

  const filteredTotal = useMemo(
    () => filteredTransactions.reduce((sum, t) => sum + t.amount, 0),
    [filteredTransactions],
  );

  // Selection is the intersection of what was ticked and what is visible.
  const validSelection = useMemo(() => {
    const visibleIds = new Set(filteredTransactions.map(t => t.id));
    return new Set([...rawSelectedIds].filter(id => visibleIds.has(id)));
  }, [rawSelectedIds, filteredTransactions]);

  const isAllSelected = filteredTransactions.length > 0 && validSelection.size === filteredTransactions.length;
  const isIndeterminate = validSelection.size > 0 && !isAllSelected;

  // Latest-state ref so the row callbacks below can stay referentially stable.
  const transactionsRef = useRef(state.transactions);
  transactionsRef.current = state.transactions;

  const handleFilterChange = (newFilters: TransactionFilters) => {
    setFilters(newFilters);
    setRawSelectedIds(new Set());
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
    setRawSelectedIds(new Set());
  };

  const handleSelectAll = (checked: boolean) => {
    setRawSelectedIds(prev => {
      const next = new Set(prev);
      filteredTransactions.forEach(t => (checked ? next.add(t.id) : next.delete(t.id)));
      return next;
    });
  };

  const handleSelectTransaction = useCallback((id: string) => {
    setRawSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleCategoryChange = useCallback(
    (id: string, categoryId: string | null) => {
      dispatch({ type: 'UPDATE_TRANSACTION', id, updates: { categoryId } });
    },
    [dispatch],
  );

  const handleEdit = useCallback((transaction: Transaction) => {
    setEditing(transaction);
    setFormOpen(true);
  }, []);

  const deleteWithUndo = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      const removed = transactionsRef.current.filter(t => idSet.has(t.id));
      if (removed.length === 0) return;
      dispatch({ type: 'DELETE_TRANSACTIONS', ids });
      showUndoToast(
        removed.length === 1 ? 'Transaction deleted' : `${removed.length} transactions deleted`,
        removed.length === 1 ? removed[0].description : 'You can undo this for a few seconds.',
        () => dispatch({ type: 'ADD_TRANSACTIONS', transactions: removed }),
      );
    },
    [dispatch],
  );

  const handleShowSimilar = useCallback((transaction: Transaction) => setSimilarFor(transaction), []);

  const handleDelete = useCallback((transaction: Transaction) => deleteWithUndo([transaction.id]), [deleteWithUndo]);

  const handleSubmitForm = (values: TransactionFormValues) => {
    if (editing) {
      dispatch({ type: 'UPDATE_TRANSACTION', id: editing.id, updates: values });
    } else {
      dispatch({
        type: 'ADD_TRANSACTIONS',
        transactions: [{ ...values, id: createId('txn'), currency: state.currency, isManualEntry: true }],
      });
    }
  };

  const handleBulkCategorize = () => {
    if (validSelection.size === 0) return;
    dispatch({ type: 'UPDATE_TRANSACTIONS', ids: [...validSelection], updates: { categoryId: bulkCategoryId } });
    setRawSelectedIds(new Set());
    setBulkCategorizeOpen(false);
    setBulkCategoryId(null);
  };

  const handleBulkDelete = () => {
    deleteWithUndo([...validSelection]);
    setRawSelectedIds(new Set());
    setBulkDeleteOpen(false);
  };

  return (
    <div className="p-4 md:p-8 space-y-4 md:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">Transactions</h1>
          <p className="text-muted-foreground mt-1 text-sm md:text-base">View and categorize your transactions</p>
        </div>
        <Button
          onClick={() => setImportOpen(true)}
          className={`w-full sm:w-auto ${state.transactions.length === 0 ? 'motion-safe:animate-wiggle' : ''}`}
        >
          <Upload className="h-4 w-4 mr-2" />
          Import CSV
        </Button>
      </div>

      <TransactionFiltersComponent filters={filters} onFiltersChange={handleFilterChange} />

      <Card>
        <CardContent className="pt-6">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search description, notes, category or amount…"
              value={search}
              onChange={handleSearchChange}
              className="pl-9"
              aria-label="Search transactions"
            />
          </div>
        </CardContent>
      </Card>

      {validSelection.size > 0 && (
        <Card>
          <CardContent className="pt-4 md:pt-6">
            <div className="flex flex-wrap items-center gap-2 md:gap-4">
              <Badge variant="secondary" className="px-3 py-1">
                {validSelection.size} selected
              </Badge>
              <Button variant="outline" size="sm" onClick={() => setRawSelectedIds(new Set())}>
                <X className="h-4 w-4 mr-1 md:mr-2" />
                <span className="hidden sm:inline">Clear Selection</span>
                <span className="sm:hidden">Clear</span>
              </Button>
              <Button variant="outline" size="sm" onClick={() => setBulkCategorizeOpen(true)}>
                <span className="hidden sm:inline">Bulk Categorize</span>
                <span className="sm:hidden">Categorize</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setBulkDeleteOpen(true)}
                className="text-destructive hover:text-destructive"
              >
                <Trash2 className="h-4 w-4 mr-1 md:mr-2" />
                <span className="hidden sm:inline">Delete Selected</span>
                <span className="sm:hidden">Delete</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 md:p-6">
          <CardTitle>Transactions</CardTitle>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Label htmlFor="compress-toggle" className="text-sm text-muted-foreground">
                Compressed
              </Label>
              <Switch id="compress-toggle" checked={isCompressed} onCheckedChange={setIsCompressed} />
            </div>
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              size="sm"
              className="md:size-default"
            >
              <Plus className="h-4 w-4 mr-1 md:mr-2" />
              <span className="hidden sm:inline">Add Transaction</span>
              <span className="sm:hidden">Add</span>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div
            className="relative w-full flex flex-col overflow-x-auto"
            style={{ height: 'calc(100vh - 250px)', minHeight: '400px' }}
          >
            <div
              className="grid border-b text-sm h-12 bg-muted/50 flex-shrink-0"
              style={{ gridTemplateColumns: GRID_TEMPLATE_COLUMNS, paddingRight: SCROLLBAR_WIDTH }}
            >
              <div className={HEADER_CELL}>
                <Checkbox
                  checked={isIndeterminate ? 'indeterminate' : isAllSelected}
                  onCheckedChange={checked => handleSelectAll(checked === true)}
                  aria-label="Select all visible transactions"
                />
              </div>
              <div className={HEADER_CELL}>Date</div>
              <div className={HEADER_CELL}>Description</div>
              <div className={HEADER_CELL}>Account</div>
              <div className={HEADER_CELL}>Type</div>
              <div className={HEADER_CELL}>Category</div>
              <div className={`${HEADER_CELL} justify-end`}>Amount</div>
              <div className={HEADER_CELL} />
            </div>

            {filteredTransactions.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground text-sm flex-1">
                {state.transactions.length === 0
                  ? 'No transactions yet. Import a CSV or add a transaction to get started.'
                  : 'No transactions match your filters or search.'}
              </div>
            ) : (
              <div className="flex-1">
                <Virtuoso
                  data={filteredTransactions}
                  style={{ height: '100%' }}
                  computeItemKey={(_, t) => t.id}
                  itemContent={(_, transaction) => (
                    <TransactionRow
                      transaction={transaction}
                      account={accountsMap.get(transaction.accountId)}
                      category={transaction.categoryId ? categoriesMap.get(transaction.categoryId) : undefined}
                      categories={state.categories}
                      isSelected={rawSelectedIds.has(transaction.id)}
                      isCompressed={isCompressed}
                      style={ROW_STYLE}
                      gridTemplateColumns={GRID_TEMPLATE_COLUMNS}
                      onSelect={handleSelectTransaction}
                      onCategoryChange={handleCategoryChange}
                      onEdit={handleEdit}
                      onDelete={handleDelete}
                      onShowSimilar={handleShowSimilar}
                      suggestion={getSuggestion(transaction)}
                    />
                  )}
                />
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
        <span>
          Showing {filteredTransactions.length} of {state.transactions.length} transactions
        </span>
        {filteredTransactions.length > 0 && (
          <span>
            Net of shown:{' '}
            <span className={`font-mono font-medium ${filteredTotal >= 0 ? 'text-success' : 'text-destructive'}`}>
              {formatCurrency(filteredTotal, { signed: true })}
            </span>
          </span>
        )}
      </div>

      <TransactionFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        transaction={editing}
        accounts={state.accounts}
        categories={state.categories}
        onSubmit={handleSubmitForm}
      />

      <Dialog open={bulkCategorizeOpen} onOpenChange={setBulkCategorizeOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Bulk Categorize Transactions</DialogTitle>
            <DialogDescription>
              Select a category to apply to {validSelection.size} selected transaction{validSelection.size !== 1 ? 's' : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-4">
            <Label htmlFor="bulk-category">Category</Label>
            <CategorySelect
              id="bulk-category"
              value={bulkCategoryId}
              onChange={setBulkCategoryId}
              categories={state.categories}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkCategorizeOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleBulkCategorize}>Apply Category</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete selected transactions?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete {validSelection.size} transaction{validSelection.size !== 1 ? 's' : ''}. You can undo
              straight afterwards.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SimilarTransactionsDialog
        transaction={similarFor ? state.transactions.find(t => t.id === similarFor.id) ?? similarFor : null}
        matches={similarMatches}
        categoriesById={categoriesMap}
        accountsById={accountsMap}
        onOpenChange={open => !open && setSimilarFor(null)}
        onApplyCategory={(ids, categoryId) => {
          dispatch({ type: 'UPDATE_TRANSACTIONS', ids, updates: { categoryId } });
          toast({
            title: `Categorised ${ids.length} transaction${ids.length !== 1 ? 's' : ''}`,
            description: categoriesMap.get(categoryId)?.name,
          });
        }}
        onShowInList={() => {
          if (similarFor) setSearch(merchantKey(similarFor.description));
          setSimilarFor(null);
        }}
      />

      <ImportWizard open={importOpen} onOpenChange={setImportOpen} />
    </div>
  );
}
