import type React from 'react';
import { NavLink, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import { Audit, Roles, Users } from './pages/Admin';
import Customers from './pages/Customers';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Products from './pages/Products';
import Stock from './pages/Stock';
import Suppliers from './pages/Suppliers';

const NAV: { to: string; label: string; perm: string; el: React.JSX.Element }[] = [
  { to: '/', label: '📊 Dashboard', perm: 'dashboard.view', el: <Dashboard /> },
  { to: '/products', label: '📦 Product', perm: 'products.view', el: <Products /> },
  { to: '/stock', label: '🏬 Stock', perm: 'stock.view', el: <Stock /> },
  { to: '/suppliers', label: '🚚 Supplier', perm: 'suppliers.view', el: <Suppliers /> },
  { to: '/customers', label: '👥 Customer', perm: 'customers.view', el: <Customers /> },
  { to: '/users', label: '🔑 User', perm: 'users.manage', el: <Users /> },
  { to: '/roles', label: '🛡️ Role / Permission', perm: 'roles.manage', el: <Roles /> },
  { to: '/audit', label: '📜 Audit Log', perm: 'audit.view', el: <Audit /> },
];

function Layout() {
  const { me, loading, can, logout } = useAuth();
  if (loading) return <p className="muted pad">লোড হচ্ছে…</p>;
  if (!me) return <Navigate to="/login" replace />;
  const items = NAV.filter((n) => can(n.perm));
  return (
    <div className="shell">
      <aside>
        <div className="brand">🌾 Chashi Bari</div>
        <nav>{items.map((n) => <NavLink key={n.to} to={n.to} end={n.to === '/'}>{n.label}</NavLink>)}</nav>
        <div className="me"><div><b>{me.name}</b><br /><small>{me.role}</small></div><button className="link" onClick={logout}>Logout</button></div>
      </aside>
      <main>
        <Routes>
          {items.map((n) => <Route key={n.to} path={n.to} element={n.el} />)}
          <Route path="*" element={items[0] ? <Navigate to={items[0].to} replace /> : <p className="pad">আপনার কোনো page-এর অনুমতি নেই। Admin-কে বলুন।</p>} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  return <Routes><Route path="/login" element={<Login />} /><Route path="/*" element={<Layout />} /></Routes>;
}
export { Outlet };
