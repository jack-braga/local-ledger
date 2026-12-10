import { lazy, Suspense } from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { FinanceProvider } from '@/contexts/FinanceContext';
import { UIPreferencesProvider } from '@/contexts/UIPreferencesContext';
import { Layout } from '@/components/Layout';

// Route-level code splitting: charts (recharts) and the import pipeline only
// load when their page is visited.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Transactions = lazy(() => import('./pages/Transactions'));
const Budget = lazy(() => import('./pages/Budget'));
const Settings = lazy(() => import('./pages/Settings'));
const Categories = lazy(() => import('./pages/Categories'));
const NotFound = lazy(() => import('./pages/NotFound'));

function PageFallback() {
  return (
    <div className="p-8 text-sm text-muted-foreground" role="status">
      Loading…
    </div>
  );
}

/** Route table. Exported separately so tests can render it inside a MemoryRouter. */
export function AppRoutes() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/transactions" element={<Transactions />} />
        <Route path="/budget" element={<Budget />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/categories" element={<Categories />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}

// HashRouter so deep links work on GitHub Pages (static hosting, base /local-ledger/).
const App = () => (
  <TooltipProvider>
    <Toaster />
    <FinanceProvider>
      <UIPreferencesProvider>
        <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <Layout>
            <AppRoutes />
          </Layout>
        </HashRouter>
      </UIPreferencesProvider>
    </FinanceProvider>
  </TooltipProvider>
);

export default App;
