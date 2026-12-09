import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from './lib/auth';
import { AppLayout, NoAccess, RequirePerm, useHomePath } from './components/layout';
import Login from './pages/Login';
import { t } from './i18n';
import { C } from './i18n/common';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Products = lazy(() => import('./pages/products/Products'));
const ProductEdit = lazy(() => import('./pages/products/ProductEdit'));
const Stock = lazy(() => import('./pages/stock/Stock'));
const Adjustment = lazy(() => import('./pages/stock/Adjustment'));
const Transfers = lazy(() => import('./pages/stock/Transfers'));
const TransferNew = lazy(() => import('./pages/stock/TransferNew'));
const Purchases = lazy(() => import('./pages/purchasing/Purchases'));
const PurchaseNew = lazy(() => import('./pages/purchasing/PurchaseNew'));
const Suppliers = lazy(() => import('./pages/purchasing/Suppliers'));
const SupplierDetail = lazy(() => import('./pages/purchasing/SupplierDetail'));
const SupplierPayments = lazy(() => import('./pages/purchasing/SupplierPayments'));
const Customers = lazy(() => import('./pages/Customers'));
const SettingsPage = lazy(() => import('./pages/settings/Settings'));
const Staff = lazy(() => import('./pages/admin/Staff'));
const Roles = lazy(() => import('./pages/admin/Roles'));
const Audit = lazy(() => import('./pages/admin/Audit'));

const Loading = () => <div className="flex h-60 items-center justify-center"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>;

function Guard({ any, children }: { any: string[]; children: ReactNode }) {
  return <RequirePerm any={any}><Suspense fallback={<Loading />}>{children}</Suspense></RequirePerm>;
}

function Home() {
  const { canAny } = useAuth();
  const home = useHomePath();
  if (canAny('dashboard.view')) return <Guard any={['dashboard.view']}><Dashboard /></Guard>;
  return home === '/' || home === '/no-access' ? <NoAccess /> : <Navigate to={home} replace />;
}

export default function App() {
  const { me, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="flex h-dvh items-center justify-center"><Loader2 className="size-7 animate-spin text-primary" /></div>;
  if (!me) return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="*" element={<Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />} />
    </Routes>
  );
  return (
    <Routes>
      <Route path="/login" element={<Navigate to={(loc.state as any)?.from || '/'} replace />} />
      <Route element={<AppLayout />}>
        <Route index element={<Home />} />
        <Route path="products" element={<Guard any={['products.view']}><Products /></Guard>} />
        <Route path="products/new" element={<Guard any={['products.create']}><ProductEdit /></Guard>} />
        <Route path="products/:id" element={<Guard any={['products.view']}><ProductEdit /></Guard>} />
        <Route path="stock" element={<Guard any={['stock.view']}><Stock /></Guard>} />
        <Route path="stock/adjust" element={<Guard any={['stock.adjust']}><Adjustment /></Guard>} />
        <Route path="transfers" element={<Guard any={['transfers.view']}><Transfers /></Guard>} />
        <Route path="transfers/new" element={<Guard any={['transfers.create']}><TransferNew /></Guard>} />
        <Route path="purchases" element={<Guard any={['purchases.view']}><Purchases /></Guard>} />
        <Route path="purchases/new" element={<Guard any={['purchases.create']}><PurchaseNew /></Guard>} />
        <Route path="suppliers" element={<Guard any={['suppliers.view']}><Suppliers /></Guard>} />
        <Route path="suppliers/:id" element={<Guard any={['suppliers.view']}><SupplierDetail /></Guard>} />
        <Route path="supplier-payments" element={<Guard any={['suppliers.balance']}><SupplierPayments /></Guard>} />
        <Route path="customers" element={<Guard any={['customers.view']}><Customers /></Guard>} />
        <Route path="settings" element={<Guard any={['settings.lists', 'settings.business', 'warehouses.manage', 'couriers.manage']}><SettingsPage /></Guard>} />
        <Route path="staff" element={<Guard any={['users.manage']}><Staff /></Guard>} />
        <Route path="roles" element={<Guard any={['roles.manage']}><Roles /></Guard>} />
        <Route path="audit" element={<Guard any={['audit.view']}><Audit /></Guard>} />
        <Route path="no-access" element={<NoAccess />} />
        <Route path="*" element={<div className="py-24 text-center"><h2 className="text-lg font-semibold">{t(C.notFound)}</h2></div>} />
      </Route>
    </Routes>
  );
}
