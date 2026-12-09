import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Dialog as D } from 'radix-ui';
import {
  ArrowLeftRight, Boxes, ChevronLeft, ClipboardList, HandCoins, KeyRound, LayoutDashboard, LogOut, Menu as MenuIcon, Moon,
  Package, Settings, ShieldCheck, ShoppingBasket, Sun, Truck, UserCog, Users, type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { Button } from './ui/core';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from './ui/overlay';
import { ChangePasswordDialog } from '@/pages/Account';

interface NavItem { to: string; label: string; icon: LucideIcon; perm?: string[] }
const NAV: { label: string; items: NavItem[] }[] = [
  { label: '', items: [{ to: '/', label: 'ড্যাশবোর্ড', icon: LayoutDashboard, perm: ['dashboard.view'] }] },
  {
    label: 'পণ্য ও স্টক', items: [
      { to: '/products', label: 'পণ্য', icon: Package, perm: ['products.view'] },
      { to: '/stock', label: 'স্টক', icon: Boxes, perm: ['stock.view'] },
      { to: '/transfers', label: 'গুদাম বদল', icon: ArrowLeftRight, perm: ['transfers.view'] },
    ],
  },
  {
    label: 'কেনা', items: [
      { to: '/purchases', label: 'কেনা', icon: ShoppingBasket, perm: ['purchases.view'] },
      { to: '/suppliers', label: 'Supplier', icon: Truck, perm: ['suppliers.view'] },
      { to: '/supplier-payments', label: 'Supplier পরিশোধ', icon: HandCoins, perm: ['suppliers.balance'] },
    ],
  },
  { label: 'বিক্রি', items: [{ to: '/customers', label: 'Customer', icon: Users, perm: ['customers.view'] }] },
  {
    label: 'পরিচালনা', items: [
      { to: '/settings', label: 'Settings', icon: Settings, perm: ['settings.lists', 'settings.business', 'warehouses.manage', 'couriers.manage'] },
      { to: '/staff', label: 'Staff', icon: UserCog, perm: ['users.manage'] },
      { to: '/roles', label: 'Role ও অনুমতি', icon: ShieldCheck, perm: ['roles.manage'] },
      { to: '/audit', label: 'কাজের লগ', icon: ClipboardList, perm: ['audit.view'] },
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
        <span className="block text-[11px] text-sidebar-muted">ব্যবসা পরিচালনা</span>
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
          <div key={g.label || 'home'}>
            {g.label && <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted/80">{g.label}</div>}
            <ul className="space-y-0.5">
              {items.map((i) => (
                <li key={i.to}>
                  <NavLink to={i.to} end={i.to === '/'} onClick={onNavigate}
                    className={({ isActive }) => cn('group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
                      isActive ? 'bg-sidebar-accent font-medium text-white' : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-white')}>
                    {({ isActive }) => (<>
                      {isActive && <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-sidebar-active" />}
                      <i.icon className={cn('size-[18px] shrink-0', isActive ? 'text-sidebar-active' : 'text-sidebar-muted group-hover:text-sidebar-foreground')} />
                      {i.label}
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
          <MenuItem onSelect={() => setPw(true)}><KeyRound />Password বদলান</MenuItem>
          <MenuSeparator />
          <MenuItem danger onSelect={() => { logout(); nav('/login'); }}><LogOut />বের হন</MenuItem>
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
      <aside className="hidden w-60 shrink-0 flex-col bg-sidebar lg:flex">
        <div className="flex h-15 items-center border-b border-white/5 px-3"><Brand /></div>
        <SideNav />
        <div className="border-t border-white/5 px-5 py-3 text-[11px] text-sidebar-muted">v0.2 · Phase 2</div>
      </aside>

      <D.Root open={mobile} onOpenChange={setMobile}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-40 bg-black/50 lg:hidden" />
          <D.Content className="fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-sidebar shadow-xl animate-in lg:hidden">
            <D.Title className="sr-only">মেনু</D.Title>
            <D.Description className="sr-only">পাতা বাছুন</D.Description>
            <div className="flex h-15 items-center border-b border-white/5 px-3"><Brand /></div>
            <SideNav onNavigate={() => setMobile(false)} />
          </D.Content>
        </D.Portal>
      </D.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-15 shrink-0 items-center gap-2 border-b bg-card/80 px-4 backdrop-blur lg:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobile(true)} aria-label="মেনু"><MenuIcon /></Button>
          <div className="flex-1" />
          <Button variant="ghost" size="icon" onClick={theme.toggle} aria-label={theme.dark ? 'আলো মোড' : 'অন্ধকার মোড'}>{theme.dark ? <Sun /> : <Moon />}</Button>
          <UserMenu />
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1400px] px-4 py-6 lg:px-8 lg:py-8"><Outlet /></div>
        </main>
      </div>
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
          <Link to={back} className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />ফিরে যান</Link>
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
      <h2 className="text-lg font-semibold">এই পাতা দেখার অনুমতি নেই</h2>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">দরকার হলে মালিক বা Manager-কে আপনার role-এ অনুমতি দিতে বলুন।</p>
    </div>
  );
}
