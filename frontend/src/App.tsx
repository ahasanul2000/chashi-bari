import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from './lib/auth';
import { AppLayout, NoAccess, RequirePerm, useHomePath } from './components/layout';
import Login from './pages/Login';
import { t } from './i18n';
import { C } from './i18n/common';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const SmsLog = lazy(() => import('./pages/sms/SmsLog'));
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
// Phase 3
const Orders = lazy(() => import('./pages/orders/Orders'));
const OrderForm = lazy(() => import('./pages/orders/OrderForm'));
const PrintOrder = lazy(() => import('./pages/orders/PrintOrder'));
const Pos = lazy(() => import('./pages/shop/Pos'));
const Sales = lazy(() => import('./pages/shop/Sales'));
const CustomerDetail = lazy(() => import('./pages/shop/CustomerDetail'));
const CustomerPayments = lazy(() => import('./pages/shop/CustomerPayments'));
const Cod = lazy(() => import('./pages/money/Cod'));
const Expenses = lazy(() => import('./pages/money/Expenses'));
const Accounts = lazy(() => import('./pages/money/Accounts'));
const AccountLedger = lazy(() => import('./pages/money/AccountLedger'));
const Reports = lazy(() => import('./pages/money/Reports'));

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
      {/* ছাপার পাতা: sidebar ছাড়া */}
      <Route path="print/order/:id" element={<Guard any={['orders.view', 'pos.sell', 'wholesale.sell']}><PrintOrder /></Guard>} />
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
        <Route path="customers/:id" element={<Guard any={['customers.view']}><CustomerDetail /></Guard>} />
        <Route path="customer-payments" element={<Guard any={['customers.balance']}><CustomerPayments /></Guard>} />
        <Route path="orders" element={<Guard any={['orders.view']}><Orders /></Guard>} />
        <Route path="orders/new" element={<Guard any={['orders.create']}><OrderForm /></Guard>} />
        <Route path="orders/:id/edit" element={<Guard any={['orders.edit']}><OrderForm /></Guard>} />
        <Route path="pos" element={<Guard any={['pos.sell', 'wholesale.sell']}><Pos /></Guard>} />
        <Route path="sales" element={<Guard any={['orders.view', 'pos.sell', 'wholesale.sell']}><Sales /></Guard>} />
        <Route path="sms" element={<Guard any={['sms.view']}><SmsLog /></Guard>} />
        <Route path="cod" element={<Guard any={['cod.view']}><Cod /></Guard>} />
        <Route path="expenses" element={<Guard any={['expenses.view']}><Expenses /></Guard>} />
        <Route path="accounts" element={<Guard any={['accounts.view']}><Accounts /></Guard>} />
        <Route path="accounts/:id" element={<Guard any={['accounts.view']}><AccountLedger /></Guard>} />
        <Route path="reports" element={<Guard any={['reports.sales', 'reports.profit']}><Reports /></Guard>} />
        <Route path="settings" element={<Guard any={['settings.lists', 'settings.business', 'settings.delivery', 'warehouses.manage', 'couriers.manage', 'settings.sms']}><SettingsPage /></Guard>} />
        <Route path="staff" element={<Guard any={['users.manage']}><Staff /></Guard>} />
        <Route path="roles" element={<Guard any={['roles.manage']}><Roles /></Guard>} />
        <Route path="audit" element={<Guard any={['audit.view']}><Audit /></Guard>} />
        <Route path="no-access" element={<NoAccess />} />
        <Route path="*" element={<div className="py-24 text-center"><h2 className="text-lg font-semibold">{t(C.notFound)}</h2></div>} />
      </Route>
    </Routes>
  );
}
