import { useState } from 'react';
import { useFinance } from '@/contexts/FinanceContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { X, ChevronDown, ChevronUp } from 'lucide-react';
import { DateRangePicker } from '@/components/DateRangePicker';
import { describeDateRange } from '@/utils/datePresets';
import { Badge } from '@/components/ui/badge';
import {
  TransactionFilters,
  DEFAULT_FILTERS,
  UNCATEGORIZED_FILTER_ID,
  countActiveFilters,
} from '@/utils/transactionFilters';

interface TransactionFiltersProps {
  filters: TransactionFilters;
  onFiltersChange: (filters: TransactionFilters) => void;
  /**
   * Which sections to show. Pages that can't use a filter hide it (e.g. Budget
   * is per-category and expense-only, so type/category filters don't apply).
   */
  sections?: { types?: boolean; categories?: boolean };
  /** Extra note shown inside the card (e.g. how a page interprets the filters). */
  note?: React.ReactNode;
}

/**
 * The shared, cross-page filter card. The same filter state drives Dashboard,
 * Transactions and Budget (via UIPreferencesContext), so changing it on one
 * page changes it everywhere.
 */
export function TransactionFiltersComponent({ filters, onFiltersChange, sections, note }: TransactionFiltersProps) {
  const { state } = useFinance();
  const [isOpen, setIsOpen] = useState(false);
  const showTypes = sections?.types ?? true;
  const showCategories = sections?.categories ?? true;

  const updateFilters = (updates: Partial<TransactionFilters>) => {
    onFiltersChange({ ...filters, ...updates });
  };

  const handleDateRangeUpdate = (values: {
    dateFrom: Date | undefined;
    dateTo: Date | undefined;
    compareFrom?: Date | undefined;
    compareTo?: Date | undefined;
  }) => {
    updateFilters({
      dateRange: {
        startDate: values.dateFrom || null,
        endDate: values.dateTo || null,
      },
    });
  };

  const toggleTransactionType = (type: string) => {
    // If clicking a specific type, remove 'all' if present
    const typesWithoutAll = filters.transactionTypes.filter(t => t !== 'all');
    const newTypes = typesWithoutAll.includes(type)
      ? typesWithoutAll.filter(t => t !== type)
      : [...typesWithoutAll, type];
    updateFilters({ transactionTypes: newTypes.length === 0 ? ['all'] : newTypes });
  };

  const toggleAccount = (accountId: string) => {
    const newAccountIds = filters.accountIds.includes(accountId)
      ? filters.accountIds.filter(id => id !== accountId)
      : [...filters.accountIds, accountId];
    updateFilters({ accountIds: newAccountIds });
  };

  const toggleCategory = (categoryId: string) => {
    const newCategoryIds = filters.categoryIds.includes(categoryId)
      ? filters.categoryIds.filter(id => id !== categoryId)
      : [...filters.categoryIds, categoryId];
    updateFilters({ categoryIds: newCategoryIds });
  };

  const selectAllCategories = () => {
    const allCategoryIds = [...state.categories.map(category => category.id), UNCATEGORIZED_FILTER_ID];
    updateFilters({ categoryIds: allCategoryIds });
  };

  const deselectAllCategories = () => {
    updateFilters({ categoryIds: [] });
  };

  const clearFilters = () => {
    onFiltersChange(DEFAULT_FILTERS);
  };

  const activeFilterCount = countActiveFilters(filters);
  const hasActiveFilters = activeFilterCount > 0;

  // One-line summary so you can see what's applied without expanding the card.
  const summary = [
    describeDateRange(filters.dateRange.startDate, filters.dateRange.endDate, new Date()),
    filters.accountIds.length > 0
      ? filters.accountIds.length === 1
        ? state.accounts.find(a => a.id === filters.accountIds[0])?.name ?? '1 account'
        : `${filters.accountIds.length} accounts`
      : 'All accounts',
    showTypes && filters.transactionTypes.length > 0 && !filters.transactionTypes.includes('all')
      ? filters.transactionTypes.map(t => (t === 'INCOME' ? 'Income' : 'Expenses')).join(' + ')
      : null,
    showCategories && filters.categoryIds.length > 0
      ? `${filters.categoryIds.length} categor${filters.categoryIds.length === 1 ? 'y' : 'ies'}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card>
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <CardHeader className="p-4 md:p-6">
          <CollapsibleTrigger asChild>
            <div className="flex items-center justify-between cursor-pointer hover:bg-accent/50 -m-4 md:-m-6 p-4 md:p-6 rounded-t-lg transition-colors">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                <CardTitle className="text-base md:text-lg">Filters</CardTitle>
                {hasActiveFilters && !isOpen && (
                  <Badge variant="secondary">
                    {activeFilterCount}
                  </Badge>
                )}
                <span className="text-sm text-muted-foreground truncate" data-testid="filter-summary">
                  {summary}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {isOpen ? (
                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                )}
              </div>
            </div>
          </CollapsibleTrigger>
        </CardHeader>
        <CollapsibleContent>
          <CardContent className="space-y-4 p-4 md:p-6 pt-0 md:pt-0">
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
        {/* Date Range Filter */}
        <div className="space-y-2">
          <Label>Date Range</Label>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <DateRangePicker
              onUpdate={handleDateRangeUpdate}
              dateFrom={filters.dateRange.startDate || undefined}
              dateTo={filters.dateRange.endDate || undefined}
              align="start"
              locale="en-AU"
              showCompare={false}
            />
            {hasActiveFilters && (
              <Button 
                variant="outline" 
                size="sm" 
                onClick={clearFilters}
              >
                <X className="h-4 w-4 mr-1" />
                Clear
              </Button>
            )}
          </div>
        </div>

        {/* Transaction Types Filter */}
        {showTypes && (
        <div className="space-y-2">
          <Label>Transaction Types</Label>
          <div className="flex flex-wrap gap-2">
            <Button
              variant={filters.transactionTypes.includes('all') ? 'default' : 'outline'}
              size="sm"
              onClick={() => updateFilters({ transactionTypes: ['all'] })}
            >
              All
            </Button>
            <Button
              variant={filters.transactionTypes.includes('INCOME') ? 'default' : 'outline'}
              size="sm"
              onClick={() => toggleTransactionType('INCOME')}
            >
              Income
            </Button>
            <Button
              variant={filters.transactionTypes.includes('EXPENSE') ? 'default' : 'outline'}
              size="sm"
              onClick={() => toggleTransactionType('EXPENSE')}
            >
              Expense
            </Button>
          </div>
        </div>

        )}

        {/* Accounts Filter */}
        <div className="space-y-2">
          <Label>Accounts</Label>
          {state.accounts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No accounts available</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {state.accounts.map((account) => (
                <Button
                  key={account.id}
                  variant={filters.accountIds.includes(account.id) ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => toggleAccount(account.id)}
                  className="flex items-center gap-2"
                >
                  <div
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: account.color }}
                  />
                  {account.name}
                </Button>
              ))}
            </div>
          )}
        </div>

        {/* Categories Filter */}
        {showCategories && (
        <div className="space-y-2">
          <Label>Categories</Label>
          <div className="space-y-2">
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={selectAllCategories}
                >
                  Select All
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={deselectAllCategories}
                >
                  Deselect All
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={filters.categoryIds.includes(UNCATEGORIZED_FILTER_ID) ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => toggleCategory(UNCATEGORIZED_FILTER_ID)}
                  className="flex items-center gap-2"
                >
                  <div className="h-2 w-2 rounded-full border border-current" />
                  Uncategorized
                </Button>
                {state.categories.map((category) => (
                  <Button
                    key={category.id}
                    variant={filters.categoryIds.includes(category.id) ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => toggleCategory(category.id)}
                    className="flex items-center gap-2"
                  >
                    <div
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: category.color || '#64748b' }}
                    />
                    {category.name}
                  </Button>
                ))}
              </div>
          </div>
        </div>
        )}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
