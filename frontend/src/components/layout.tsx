import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Dialog as D } from 'radix-ui';
import {
  ArrowLeftRight, BarChart3, Boxes, ChevronLeft, ClipboardList, HandCoins, KeyRound, LayoutDashboard, LogOut, Menu as MenuIcon, Moon,
  Package, PackageCheck, Receipt, ReceiptText, Settings, ShieldCheck, ShoppingBasket, ShoppingCart, Store, Sun, Truck, UserCog, Users, Wallet, WalletCards, type LucideIcon, MessageSquareText } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { Button } from './ui/core';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from './ui/overlay';
import { ChangePasswordDialog } from '@/pages/Account';
import { t, useLang, type Msg } from '@/i18n';
import { C, L } from '@/i18n/common';

interface NavItem { to: string; label: Msg; icon: LucideIcon; perm?: string[] }
const NAV: { label: Msg | null; items: NavItem[] }[] = [
  { label: null, items: [{ to: '/', label: L.navDashboard, icon: LayoutDashboard, perm: ['dashboard.view'] }] },
  {
    label: L.navGroupSales, items: [
      { to: '/orders', label: L.navOrders, icon: ShoppingCart, perm: ['orders.view'] },
      { to: '/pos', label: L.navPos, icon: Store, perm: ['pos.sell', 'wholesale.sell'] },
      { to: '/sales', label: L.navSales, icon: ReceiptText, perm: ['orders.view', 'pos.sell', 'wholesale.sell'] },
      { to: '/customers', label: L.navCustomers, icon: Users, perm: ['customers.view'] },
      { to: '/customer-payments', label: L.navCustomerPayments, icon: WalletCards, perm: ['customers.balance'] },
      { to: '/sms', label: L.navSms, icon: MessageSquareText, perm: ['sms.view'] },
    ],
  },
  {
    label: L.navGroupCatalog, items: [
      { to: '/products', label: L.navProducts, icon: Package, perm: ['products.view'] },
      { to: '/stock', label: L.navStock, icon: Boxes, perm: ['stock.view'] },
      { to: '/transfers', label: L.navTransfers, icon: ArrowLeftRight, perm: ['transfers.view'] },
    ],
  },
  {
    label: L.navGroupPurchase, items: [
      { to: '/purchases', label: L.navPurchases, icon: ShoppingBasket, perm: ['purchases.view'] },
      { to: '/suppliers', label: L.navSuppliers, icon: Truck, perm: ['suppliers.view'] },
      { to: '/supplier-payments', label: L.navSupplierPayments, icon: HandCoins, perm: ['suppliers.balance'] },
    ],
  },
  {
    label: L.navGroupMoney, items: [
      { to: '/cod', label: L.navCod, icon: PackageCheck, perm: ['cod.view'] },
      { to: '/expenses', label: L.navExpenses, icon: Receipt, perm: ['expenses.view'] },
      { to: '/accounts', label: L.navAccounts, icon: Wallet, perm: ['accounts.view'] },
      { to: '/reports', label: L.navReports, icon: BarChart3, perm: ['reports.sales', 'reports.profit'] },
    ],
  },
  {
    label: L.navGroupAdmin, items: [
      { to: '/settings', label: L.navSettings, icon: Settings, perm: ['settings.lists', 'settings.business', 'settings.delivery', 'warehouses.manage', 'couriers.manage', 'settings.sms'] },
      { to: '/staff', label: L.navStaff, icon: UserCog, perm: ['users.manage'] },
      { to: '/roles', label: L.navRoles, icon: ShieldCheck, perm: ['roles.manage'] },
      { to: '/audit', label: L.navAudit, icon: ClipboardList, perm: ['audit.view'] },
    ],
  },
];

/** প্রথম যে পাতা দেখার অনুমতি আছে */
export function useHomePath() {
  const { canAny } = useAuth();
  for (const g of NAV) for (const i of g.items) if (!i.perm || canAny(...i.perm)) return i.to;
  return '/no-access';
}

function useTheme() {
  const [dark, setDark] = useState(() => localStorage.getItem('cb.theme') === 'dark');
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('cb.theme', dark ? 'dark' : 'light');
  }, [dark]);
  return { dark, toggle: () => setDark((d) => !d) };
}

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2.5 px-2">
      <span className="flex size-8 items-center justify-center rounded-lg bg-sidebar-active/15 text-sidebar-active">
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
          <path d="M12 21V9m0 0c0-2.5 1.8-4.5 4.5-4.5 0 2.5-1.8 4.5-4.5 4.5Zm0 4c0-2.5-1.8-4.5-4.5-4.5 0 2.5 1.8 4.5 4.5 4.5Zm0 4.5c0-2.5 1.8-4.5 4.5-4.5 0 2.5-1.8 4.5-4.5 4.5Z" />
        </svg>
      </span>
      <span className="leading-tight">
        <span className="block text-[15px] font-semibold text-white">Chashi Bari</span>
        <span className="block text-[11px] text-sidebar-muted">{t(L.brandTag)}</span>
      </span>
    </Link>
  );
}

function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const { canAny } = useAuth();
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {NAV.map((g) => {
        const items = g.items.filter((i) => !i.perm || canAny(...i.perm));
        if (!items.length) return null;
        return (
          <div key={g.label?.[1] ?? 'home'}>
            {g.label && <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted/80">{t(g.label)}</div>}
            <ul className="space-y-0.5">
              {items.map((i) => (
                <li key={i.to}>
                  <NavLink to={i.to} end={i.to === '/'} onClick={onNavigate}
                    className={({ isActive }) => cn('group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
                      isActive ? 'bg-sidebar-accent font-medium text-white' : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-white')}>
                    {({ isActive }) => (<>
                      {isActive && <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-sidebar-active" />}
                      <i.icon className={cn('size-[18px] shrink-0', isActive ? 'text-sidebar-active' : 'text-sidebar-muted group-hover:text-sidebar-foreground')} />
                      {t(i.label)}
                    </>)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function UserMenu() {
  const { me, logout } = useAuth();
  const nav = useNavigate();
  const [pw, setPw] = useState(false);
  if (!me) return null;
  const initials = me.name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <button className="flex items-center gap-2.5 rounded-lg p-1 pr-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
            <span className="flex size-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{initials}</span>
            <span className="hidden leading-tight sm:block">
              <span className="block text-sm font-medium">{me.name}</span>
              <span className="block max-w-40 truncate text-xs text-muted-foreground">{me.roles.join(', ')}</span>
            </span>
          </button>
        </MenuTrigger>
        <MenuContent className="w-56">
          <MenuLabel>@{me.username}</MenuLabel>
          <MenuItem onSelect={() => setPw(true)}><KeyRound />{t(L.changePassword)}</MenuItem>
          <MenuSeparator />
          <MenuItem danger onSelect={() => { logout(); nav('/login'); }}><LogOut />{t(L.logout)}</MenuItem>
        </MenuContent>
      </Menu>
      <ChangePasswordDialog open={pw} onOpenChange={setPw} />
    </>
  );
}

export function AppLayout() {
  const [mobile, setMobile] = useState(false);
  const theme = useTheme();
  const loc = useLocation();
  useEffect(() => { document.querySelector('main')?.scrollTo(0, 0); }, [loc.pathname]);

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside className="no-print hidden w-60 shrink-0 flex-col bg-sidebar lg:flex">
        <div className="flex h-15 items-center border-b border-white/5 px-3"><Brand /></div>
        <SideNav />
        <div className="border-t border-white/5 px-5 py-3 text-[11px] text-sidebar-muted">v0.4 · Phase 4</div>
      </aside>

      <D.Root open={mobile} onOpenChange={setMobile}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-40 bg-black/50 lg:hidden" />
          <D.Content className="fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-sidebar shadow-xl animate-in lg:hidden">
            <D.Title className="sr-only">{t(L.menu)}</D.Title>
            <D.Description className="sr-only">{t(L.choosePage)}</D.Description>
            <div className="flex h-15 items-center border-b border-white/5 px-3"><Brand /></div>
            <SideNav onNavigate={() => setMobile(false)} />
          </D.Content>
        </D.Portal>
      </D.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-15 shrink-0 items-center gap-2 border-b bg-card/80 px-4 backdrop-blur lg:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobile(true)} aria-label={t(L.menu)}><MenuIcon /></Button>
          <div className="flex-1" />
          <LangSwitch />
          <Button variant="ghost" size="icon" onClick={theme.toggle} aria-label={t(theme.dark ? L.lightMode : L.darkMode)}>{theme.dark ? <Sun /> : <Moon />}</Button>
          <UserMenu />
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1400px] px-4 py-6 lg:px-8 lg:py-8"><Outlet /></div>
        </main>
      </div>
    </div>
  );
}

/** বাংলা ⇄ English — দুই অংশের বোতাম, এখনকারটা গাঢ় */
export function LangSwitch({ className }: { className?: string }) {
  const { lang, setLang } = useLang();
  return (
    <div role="group" aria-label={t(L.language)} className={cn('inline-flex h-8 items-center rounded-lg border bg-card p-0.5 text-xs font-medium', className)}>
      {(['bn', 'en'] as const).map((l) => (
        <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l}
          className={cn('h-full rounded-md px-2.5 transition-colors', lang === l ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
          {l === 'bn' ? 'বাংলা' : 'EN'}
        </button>
      ))}
    </div>
  );
}

/** প্রতিটা পাতার শিরোনাম + বোতাম */
export function PageHeader({ title, description, actions, back, badge }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: string; badge?: ReactNode }) {
  useEffect(() => { if (typeof title === 'string') document.title = `${title} · Chashi Bari`; }, [title]);
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && (
          <Link to={back} className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />{t(C.back)}</Link>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {badge}
        </div>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** অনুমতি না থাকলে কিছু দেখায় না */
export function Can({ perm, any, children, fallback = null }: { perm?: string | string[]; any?: string[]; children: ReactNode; fallback?: ReactNode }) {
  const { can, canAny } = useAuth();
  const ok = any ? canAny(...any) : perm ? can(...([] as string[]).concat(perm)) : true;
  return <>{ok ? children : fallback}</>;
}

export function RequirePerm({ any, children }: { any: string[]; children: ReactNode }) {
  const { canAny } = useAuth();
  if (!canAny(...any)) return <NoAccess />;
  return <>{children}</>;
}

export function NoAccess() {
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-muted"><ShieldCheck className="size-6 text-muted-foreground" /></div>
      <h2 className="text-lg font-semibold">{t(L.noAccessTitle)}</h2>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{t(L.noAccessHint)}</p>
    </div>
  );
}
