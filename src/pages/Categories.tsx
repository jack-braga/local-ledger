import { useMemo, useState } from 'react';
import { useFinance } from '@/contexts/FinanceContext';
import { useUIPreferences } from '@/contexts/UIPreferencesContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Plus, Trash2, ChevronUp, ChevronDown, Edit, CheckCircle2, XCircle, Play, Wand2 } from 'lucide-react';
import { Category, CategoryRule, RuleTargetType } from '@/types/finance';
import { toast } from '@/hooks/use-toast';
import { showUndoToast } from '@/lib/undoToast';
import { compilePattern, categorizeUncategorized, isValidRegex, getTransactionType } from '@/utils/categoryMatcher';
import { formatCurrency } from '@/lib/format';
import { createId, isHexColor, randomHexColor } from '@/lib/ids';
import { CategoryDot } from '@/components/CategorySelect';

// Edit/delete buttons: always visible on touch screens, revealed on hover on desktop.
const HOVER_ACTIONS = 'flex gap-1 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity';

interface CategoryStats {
  count: number;
  /** Signed sum: negative = net spending, positive = net income. */
  net: number;
}

export default function Categories() {
  const { state, dispatch } = useFinance();
  const { categoriesActiveTab: activeTab, setCategoriesActiveTab: setActiveTab } = useUIPreferences();
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [ruleDialogOpen, setRuleDialogOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editingRule, setEditingRule] = useState<CategoryRule | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<Category | null>(null);

  // Category form state
  const [categoryName, setCategoryName] = useState('');
  const [categoryColor, setCategoryColor] = useState('#64748b');
  const [budgetAmount, setBudgetAmount] = useState('');

  // Rule form state
  const [ruleCategoryId, setRuleCategoryId] = useState('');
  const [ruleMatchType, setRuleMatchType] = useState<'contains' | 'regex'>('contains');
  const [rulePattern, setRulePattern] = useState('');
  const [ruleCaseSensitive, setRuleCaseSensitive] = useState(false);
  const [ruleTargetType, setRuleTargetType] = useState<RuleTargetType>('EXPENSE');
  const [testMatchText, setTestMatchText] = useState('');

  // One pass over transactions for every category's count and net total.
  const categoryStats = useMemo(() => {
    const stats = new Map<string, CategoryStats>();
    for (const t of state.transactions) {
      if (!t.categoryId) continue;
      const s = stats.get(t.categoryId) ?? { count: 0, net: 0 };
      s.count++;
      s.net += t.amount;
      stats.set(t.categoryId, s);
    }
    return stats;
  }, [state.transactions]);

  const ruleCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of state.rules) counts.set(r.categoryId, (counts.get(r.categoryId) ?? 0) + 1);
    return counts;
  }, [state.rules]);

  /** How many transactions each rule matches (any category), to spot dead or over-eager rules. */
  const ruleMatchCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rule of state.rules) {
      const test = compilePattern(rule.pattern, rule.matchType, rule.caseSensitive);
      let n = 0;
      for (const t of state.transactions) {
        if (rule.targetType !== 'ALL' && rule.targetType !== getTransactionType(t.amount)) continue;
        if (test(t.description)) n++;
      }
      counts.set(rule.id, n);
    }
    return counts;
  }, [state.rules, state.transactions]);

  const budgetsByCategory = useMemo(() => new Map(state.budgets.map(b => [b.categoryId, b])), [state.budgets]);
  const categoriesById = useMemo(() => new Map(state.categories.map(c => [c.id, c])), [state.categories]);
  const uncategorizedCount = useMemo(() => state.transactions.filter(t => !t.categoryId).length, [state.transactions]);

  // --- Categories -----------------------------------------------------------

  const handleCreateCategory = () => {
    setEditingCategory(null);
    setCategoryName('');
    setCategoryColor(randomHexColor());
    setBudgetAmount('');
    setCategoryDialogOpen(true);
  };

  const handleEditCategory = (category: Category) => {
    setEditingCategory(category);
    setCategoryName(category.name);
    setCategoryColor(category.color && isHexColor(category.color) ? category.color : '#64748b');
    const existingBudget = budgetsByCategory.get(category.id);
    setBudgetAmount(existingBudget ? String(existingBudget.monthlyAmount) : '');
    setCategoryDialogOpen(true);
  };

  const handleSaveCategory = () => {
    const name = categoryName.trim();
    if (!name) {
      toast({ title: 'Validation error', description: 'Category name is required', variant: 'destructive' });
      return;
    }
    const duplicate = state.categories.find(
      c => c.name.toLowerCase() === name.toLowerCase() && c.id !== editingCategory?.id,
    );
    if (duplicate) {
      toast({ title: 'Validation error', description: `A category called "${duplicate.name}" already exists`, variant: 'destructive' });
      return;
    }
    const budgetText = budgetAmount.trim();
    const parsedBudget = budgetText ? Number(budgetText) : 0;
    if (budgetText && (!Number.isFinite(parsedBudget) || parsedBudget < 0)) {
      toast({ title: 'Validation error', description: 'Budget must be a positive number (or empty)', variant: 'destructive' });
      return;
    }

    let categoryId: string;
    if (editingCategory) {
      categoryId = editingCategory.id;
      dispatch({ type: 'UPDATE_CATEGORY', id: categoryId, updates: { name, color: categoryColor } });
      toast({ title: 'Category updated', description: `${name} has been updated` });
    } else {
      categoryId = createId('cat');
      dispatch({ type: 'ADD_CATEGORY', category: { id: categoryId, name, color: categoryColor } });
      toast({ title: 'Category created', description: `${name} has been created` });
    }

    if (parsedBudget > 0) {
      dispatch({ type: 'SET_BUDGET', budget: { categoryId, monthlyAmount: parsedBudget } });
    } else if (budgetsByCategory.has(categoryId)) {
      dispatch({ type: 'DELETE_BUDGET', categoryId });
    }
    setCategoryDialogOpen(false);
  };

  const confirmDeleteCategory = () => {
    if (!deletingCategory) return;
    dispatch({ type: 'DELETE_CATEGORY', id: deletingCategory.id });
    toast({ title: 'Category deleted', description: `${deletingCategory.name} has been deleted` });
    setDeletingCategory(null);
  };

  // --- Rules ----------------------------------------------------------------

  const handleCreateRule = () => {
    setEditingRule(null);
    setRuleCategoryId(state.categories[0]?.id ?? '');
    setRuleMatchType('contains');
    setRulePattern('');
    setRuleCaseSensitive(false);
    setRuleTargetType('EXPENSE');
    setTestMatchText('');
    setRuleDialogOpen(true);
  };

  const handleEditRule = (rule: CategoryRule) => {
    setEditingRule(rule);
    setRuleCategoryId(rule.categoryId);
    setRuleMatchType(rule.matchType);
    setRulePattern(rule.pattern);
    setRuleCaseSensitive(rule.caseSensitive || false);
    setRuleTargetType(rule.targetType);
    setTestMatchText('');
    setRuleDialogOpen(true);
  };

  const isPatternValid = rulePattern.trim() !== '' && (ruleMatchType !== 'regex' || isValidRegex(rulePattern));

  // Derived (not stored) so it always reflects the current pattern/type/case settings.
  const testMatchResult = useMemo(() => {
    if (!testMatchText || !rulePattern) return null;
    return compilePattern(rulePattern, ruleMatchType, ruleCaseSensitive)(testMatchText);
  }, [testMatchText, rulePattern, ruleMatchType, ruleCaseSensitive]);

  const handleSaveRule = () => {
    if (!ruleCategoryId) {
      toast({ title: 'Validation error', description: 'Please select a category', variant: 'destructive' });
      return;
    }
    if (!isPatternValid) {
      toast({
        title: 'Validation error',
        description: rulePattern.trim() ? 'Invalid regex pattern' : 'Pattern is required',
        variant: 'destructive',
      });
      return;
    }
    const fields = {
      categoryId: ruleCategoryId,
      matchType: ruleMatchType,
      pattern: rulePattern.trim(),
      caseSensitive: ruleCaseSensitive,
      targetType: ruleTargetType,
    };
    if (editingRule) {
      dispatch({ type: 'UPDATE_RULE', id: editingRule.id, updates: fields });
      toast({ title: 'Rule updated', description: 'Rule has been updated' });
    } else {
      dispatch({ type: 'ADD_RULE', rule: { id: createId('rule'), ...fields } });
      toast({ title: 'Rule created', description: 'Rule has been created' });
    }
    setRuleDialogOpen(false);
  };

  const handleDeleteRule = (rule: CategoryRule) => {
    if (!confirm('Delete this rule?')) return;
    dispatch({ type: 'DELETE_RULE', id: rule.id });
    toast({ title: 'Rule deleted', description: 'Rule has been deleted' });
  };

  const handleMoveRule = (ruleId: string, direction: 'up' | 'down') => {
    const currentIndex = state.rules.findIndex(r => r.id === ruleId);
    const newIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (currentIndex === -1 || newIndex < 0 || newIndex >= state.rules.length) return;
    const ids = state.rules.map(r => r.id);
    [ids[currentIndex], ids[newIndex]] = [ids[newIndex], ids[currentIndex]];
    dispatch({ type: 'REORDER_RULES', ruleIds: ids });
  };

  /** Categorise uncategorised transactions with the given rules (first match wins), with undo. */
  const applyRules = (rules: CategoryRule[], label: string) => {
    if (uncategorizedCount === 0) {
      toast({ title: 'Nothing to do', description: 'There are no uncategorised transactions.' });
      return;
    }
    const assignments = categorizeUncategorized(state.transactions, rules);
    if (assignments.length === 0) {
      toast({ title: 'No matches found', description: `${label} didn't match any uncategorised transactions.` });
      return;
    }
    dispatch({ type: 'SET_TRANSACTION_CATEGORIES', assignments });
    showUndoToast(
      `Categorised ${assignments.length} transaction${assignments.length !== 1 ? 's' : ''}`,
      `${uncategorizedCount - assignments.length} still uncategorised.`,
      () => dispatch({ type: 'SET_TRANSACTION_CATEGORIES', assignments: assignments.map(a => ({ id: a.id, categoryId: null })) }),
    );
  };

  // --- Render ---------------------------------------------------------------

  const renderCategoryList = () => {
    if (state.categories.length === 0) {
      return (
        <div className="text-center py-12 text-muted-foreground">
          <p>No categories yet.</p>
          <Button onClick={handleCreateCategory} className="mt-4 motion-safe:animate-wiggle" size="sm">
            <Plus className="h-4 w-4 mr-2" />
            Create Category
          </Button>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {state.categories.map(category => {
          const stats = categoryStats.get(category.id) ?? { count: 0, net: 0 };
          const ruleCount = ruleCounts.get(category.id) ?? 0;
          const budget = budgetsByCategory.get(category.id);
          return (
            <Card key={category.id} className="group">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <CategoryDot color={category.color} />
                    <CardTitle className="text-base truncate">{category.name}</CardTitle>
                  </div>
                  <div className={HOVER_ACTIONS}>
                    <Button variant="ghost" size="sm" onClick={() => handleEditCategory(category)} aria-label={`Edit ${category.name}`}>
                      <Edit className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeletingCategory(category)} aria-label={`Delete ${category.name}`}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                <div>
                  <p className="text-xs text-muted-foreground">Net total (all time)</p>
                  <p className={`text-xl font-bold font-mono ${stats.net >= 0 ? 'text-success' : ''}`}>
                    {formatCurrency(stats.net, { signed: stats.net > 0 })}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {stats.count} transaction{stats.count !== 1 ? 's' : ''} · {ruleCount} rule{ruleCount !== 1 ? 's' : ''}
                  </p>
                </div>
                {budget && (
                  <div className="mt-2 pt-2 border-t">
                    <p className="text-xs text-muted-foreground">Budget</p>
                    <p className="text-sm font-mono font-medium">{formatCurrency(budget.monthlyAmount)}/mo</p>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    );
  };

  const renderRules = () => {
    if (state.rules.length === 0) {
      return (
        <div className="text-center py-12 text-muted-foreground">
          <p>No rules yet. Create rules to automatically categorize transactions.</p>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            Rules are matched top to bottom; the first match wins. {uncategorizedCount} transaction
            {uncategorizedCount !== 1 ? 's are' : ' is'} uncategorised.
          </p>
          <Button variant="outline" size="sm" onClick={() => applyRules(state.rules, 'Your rules')} disabled={uncategorizedCount === 0}>
            <Wand2 className="h-4 w-4 mr-2" />
            Apply all rules to uncategorised
          </Button>
        </div>
        <div className="space-y-2">
          {state.rules.map((rule, index) => {
            const category = categoriesById.get(rule.categoryId);
            const matches = ruleMatchCounts.get(rule.id) ?? 0;
            return (
              <Card key={rule.id}>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-4 flex-1 min-w-0">
                      <div className="flex flex-col gap-1">
                        <Button variant="ghost" size="sm" onClick={() => handleMoveRule(rule.id, 'up')} disabled={index === 0} aria-label="Move rule up">
                          <ChevronUp className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleMoveRule(rule.id, 'down')}
                          disabled={index === state.rules.length - 1}
                          aria-label="Move rule down"
                        >
                          <ChevronDown className="h-4 w-4" />
                        </Button>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <Badge variant="outline">{rule.matchType === 'contains' ? 'String' : 'Regex'}</Badge>
                          {rule.caseSensitive && <Badge variant="outline" className="text-xs">Case Sensitive</Badge>}
                          <Badge variant="outline" className="text-xs">{rule.targetType}</Badge>
                          <Badge variant={matches === 0 ? 'secondary' : 'outline'} className="text-xs" title="Transactions this rule matches">
                            {matches} match{matches !== 1 ? 'es' : ''}
                          </Badge>
                        </div>
                        <p className="font-mono text-sm break-all">{rule.pattern}</p>
                        {category && (
                          <div className="flex items-center gap-2 mt-1">
                            <CategoryDot color={category.color} className="h-2 w-2" />
                            <span className="text-xs text-muted-foreground">{category.name}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-1 sm:gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => applyRules([rule], 'This rule')}
                        title="Apply rule to all uncategorized transactions"
                        aria-label="Apply rule to uncategorized transactions"
                      >
                        <Play className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => handleEditRule(rule)} aria-label="Edit rule">
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => handleDeleteRule(rule)} aria-label="Delete rule">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    );
  };

  const deletingStats = deletingCategory ? categoryStats.get(deletingCategory.id) : undefined;
  const deletingRuleCount = deletingCategory ? ruleCounts.get(deletingCategory.id) ?? 0 : 0;

  return (
    <div className="p-4 md:p-8 space-y-4 md:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">Categories & Rules</h1>
          <p className="text-muted-foreground mt-1 text-sm md:text-base">Manage transaction categories, rules, and budgets</p>
        </div>
        <Button onClick={activeTab === 'rules' ? handleCreateRule : handleCreateCategory} className="w-full sm:w-auto">
          <Plus className="h-4 w-4 mr-2" />
          {activeTab === 'rules' ? 'Create Rule' : 'Create Category'}
        </Button>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList>
          <TabsTrigger value="categories">Categories</TabsTrigger>
          <TabsTrigger value="rules">Rules</TabsTrigger>
        </TabsList>
        <TabsContent value="categories" className="space-y-4">
          {renderCategoryList()}
        </TabsContent>
        <TabsContent value="rules" className="space-y-4">
          {renderRules()}
        </TabsContent>
      </Tabs>

      {/* Category Dialog */}
      <Dialog open={categoryDialogOpen} onOpenChange={setCategoryDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingCategory ? 'Edit Category' : 'Create Category'}</DialogTitle>
            <DialogDescription className="sr-only">Category name, colour and optional monthly budget</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="category-name">Name</Label>
              <Input
                id="category-name"
                value={categoryName}
                onChange={e => setCategoryName(e.target.value)}
                placeholder="e.g., Groceries"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="category-color">Color</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="category-color"
                  type="color"
                  value={categoryColor}
                  onChange={e => setCategoryColor(e.target.value)}
                  className="w-20 h-10"
                />
                <Input
                  value={categoryColor}
                  onChange={e => setCategoryColor(e.target.value)}
                  placeholder="#64748b"
                  className="flex-1 font-mono"
                  aria-label="Color hex value"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="category-budget">Monthly Budget (optional)</Label>
              <Input
                id="category-budget"
                type="number"
                step="0.01"
                min="0"
                value={budgetAmount}
                onChange={e => setBudgetAmount(e.target.value)}
                placeholder="0.00"
              />
              <p className="text-xs text-muted-foreground">Set a monthly limit to track spending on the Budget page.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCategoryDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveCategory}>{editingCategory ? 'Update' : 'Create'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Category Confirmation */}
      <AlertDialog open={deletingCategory !== null} onOpenChange={open => !open && setDeletingCategory(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deletingCategory?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingStats?.count ?? 0} transaction(s) will become uncategorised, and {deletingRuleCount} rule(s)
              {budgetsByCategory.has(deletingCategory?.id ?? '') ? ' and its budget' : ''} will be deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteCategory} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Rule Dialog */}
      <Dialog open={ruleDialogOpen} onOpenChange={setRuleDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingRule ? 'Edit Rule' : 'Create Rule'}</DialogTitle>
            <DialogDescription className="sr-only">Pattern used to auto-categorise transactions</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="rule-category">Category</Label>
              <Select value={ruleCategoryId} onValueChange={setRuleCategoryId}>
                <SelectTrigger id="rule-category">
                  <SelectValue placeholder={state.categories.length ? 'Select category' : 'Create a category first'} />
                </SelectTrigger>
                <SelectContent>
                  {state.categories.map(cat => (
                    <SelectItem key={cat.id} value={cat.id}>
                      <div className="flex items-center gap-2">
                        <CategoryDot color={cat.color} />
                        <span>{cat.name}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="rule-target-type">Target Transaction Type</Label>
              <Select value={ruleTargetType} onValueChange={value => setRuleTargetType(value as RuleTargetType)}>
                <SelectTrigger id="rule-target-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Types</SelectItem>
                  <SelectItem value="EXPENSE">Expense</SelectItem>
                  <SelectItem value="INCOME">Income</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="rule-match-type">Match Type</Label>
              <Select value={ruleMatchType} onValueChange={value => setRuleMatchType(value as 'contains' | 'regex')}>
                <SelectTrigger id="rule-match-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="contains">String Match</SelectItem>
                  <SelectItem value="regex">Regex</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="rule-pattern">Pattern</Label>
              <Input
                id="rule-pattern"
                value={rulePattern}
                onChange={e => setRulePattern(e.target.value)}
                placeholder={ruleMatchType === 'contains' ? 'e.g., woolworths' : 'e.g., ^WOOLWORTHS'}
              />
              {ruleMatchType === 'regex' && rulePattern && !isValidRegex(rulePattern) && (
                <p className="text-xs text-destructive">Invalid regex pattern</p>
              )}
            </div>
            <div className="flex items-center space-x-2">
              <Switch id="rule-case-sensitive" checked={ruleCaseSensitive} onCheckedChange={setRuleCaseSensitive} />
              <Label htmlFor="rule-case-sensitive">Case Sensitive</Label>
            </div>
            <div className="space-y-2 border-t pt-4">
              <Label htmlFor="test-match">Test Match</Label>
              <div className="flex gap-2">
                <Input
                  id="test-match"
                  value={testMatchText}
                  onChange={e => setTestMatchText(e.target.value)}
                  placeholder="Paste a sample transaction description"
                  className="flex-1"
                />
                {testMatchResult !== null && (
                  <div className="flex items-center">
                    {testMatchResult ? (
                      <CheckCircle2 className="h-5 w-5 text-success" />
                    ) : (
                      <XCircle className="h-5 w-5 text-destructive" />
                    )}
                  </div>
                )}
              </div>
              {testMatchResult !== null && (
                <p className={`text-xs ${testMatchResult ? 'text-success' : 'text-destructive'}`}>
                  {testMatchResult ? 'Match found!' : 'No match'}
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRuleDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveRule} disabled={!isPatternValid}>
              {editingRule ? 'Update' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
