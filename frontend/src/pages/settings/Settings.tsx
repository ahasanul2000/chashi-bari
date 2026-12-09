import { useSearchParams } from 'react-router-dom';
import { Building2, List, Truck, Warehouse } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { PageHeader } from '@/components/layout';
import { cn } from '@/lib/utils';
import BusinessSettings from './Business';
import ListsSettings from './Lists';
import WarehousesSettings from './Warehouses';
import CouriersSettings from './Couriers';

const TABS = [
  { key: 'business', label: 'ব্যবসা ও Invoice', icon: Building2, perm: 'settings.business', el: BusinessSettings, desc: 'নাম, ঠিকানা, logo, invoice-এর ধরন' },
  { key: 'lists', label: 'তালিকা', icon: List, perm: 'settings.lists', el: ListsSettings, desc: 'Category, unit, payment-এর মাধ্যম…' },
  { key: 'warehouses', label: 'গুদাম', icon: Warehouse, perm: 'warehouses.manage', el: WarehousesSettings, desc: 'গুদাম ও দোকানের তালিকা' },
  { key: 'couriers', label: 'Courier account', icon: Truck, perm: 'couriers.manage', el: CouriersSettings, desc: 'Steadfast, Pathao, RedX…' },
];

export default function Settings() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tabs = TABS.filter((t) => can(t.perm));
  const active = tabs.find((t) => t.key === sp.get('tab')) ?? tabs[0];
  const El = active?.el;
  return (
    <>
      <PageHeader title="Settings" description="ব্যবসা নিজের মত সাজান — সব তালিকা ও account এখান থেকে" />
      <div className="grid gap-6 lg:grid-cols-[15rem_1fr]">
        <nav className="flex gap-1 overflow-x-auto lg:flex-col">
          {tabs.map((t) => (
            <button key={t.key} type="button" onClick={() => setSp({ tab: t.key }, { replace: true })}
              className={cn('flex shrink-0 items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors', t.key === active.key ? 'bg-card shadow-xs ring-1 ring-border' : 'hover:bg-muted')}>
              <t.icon className={cn('mt-0.5 size-4 shrink-0', t.key === active.key ? 'text-primary' : 'text-muted-foreground')} />
              <span>
                <span className="block text-sm font-medium">{t.label}</span>
                <span className="hidden text-xs text-muted-foreground lg:block">{t.desc}</span>
              </span>
            </button>
          ))}
        </nav>
        <div className="min-w-0">{El && <El />}</div>
      </div>
    </>
  );
}
