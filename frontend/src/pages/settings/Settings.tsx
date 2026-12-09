import { useSearchParams } from 'react-router-dom';
import { Building2, List, MapPinned, MessageSquareText, Truck, Warehouse } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { PageHeader } from '@/components/layout';
import { cn } from '@/lib/utils';
import BusinessSettings from './Business';
import ListsSettings from './Lists';
import WarehousesSettings from './Warehouses';
import CouriersSettings from './Couriers';
import ZonesSettings from './Zones';
import SmsSettings from './Sms';
import { t, t as tr } from '@/i18n';
import { ST } from '@/i18n/admin';

const TABS = [
  { key: 'business', label: ST.tabBusiness, icon: Building2, perm: 'settings.business', el: BusinessSettings, desc: ST.tabBusinessDesc },
  { key: 'lists', label: ST.tabLists, icon: List, perm: 'settings.lists', el: ListsSettings, desc: ST.tabListsDesc },
  { key: 'warehouses', label: ST.tabWarehouses, icon: Warehouse, perm: 'warehouses.manage', el: WarehousesSettings, desc: ST.tabWarehousesDesc },
  { key: 'zones', label: ST.tabZones, icon: MapPinned, perm: 'settings.delivery', el: ZonesSettings, desc: ST.tabZonesDesc },
  { key: 'couriers', label: ST.tabCouriers, icon: Truck, perm: 'couriers.manage', el: CouriersSettings, desc: ST.tabCouriersDesc },
  { key: 'sms', label: ST.tabSms, icon: MessageSquareText, perm: 'settings.sms', el: SmsSettings, desc: ST.tabSmsDesc },
];

export default function Settings() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tabs = TABS.filter((t) => can(t.perm));
  const active = tabs.find((t) => t.key === sp.get('tab')) ?? tabs[0];
  const El = active?.el;
  return (
    <>
      <PageHeader title={t(ST.title)} description={t(ST.description)} />
      <div className="grid gap-6 lg:grid-cols-[15rem_1fr]">
        <nav className="flex gap-1 overflow-x-auto lg:flex-col">
          {tabs.map((t) => (
            <button key={t.key} type="button" onClick={() => setSp({ tab: t.key }, { replace: true })}
              className={cn('flex shrink-0 items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors', t.key === active.key ? 'bg-card shadow-xs ring-1 ring-border' : 'hover:bg-muted')}>
              <t.icon className={cn('mt-0.5 size-4 shrink-0', t.key === active.key ? 'text-primary' : 'text-muted-foreground')} />
              <span>
                <span className="block text-sm font-medium">{tr(t.label)}</span>
                <span className="hidden text-xs text-muted-foreground lg:block">{tr(t.desc)}</span>
              </span>
            </button>
          ))}
        </nav>
        <div className="min-w-0">{El && <El />}</div>
      </div>
    </>
  );
}
