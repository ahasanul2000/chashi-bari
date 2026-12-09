import { money } from '../api';
import { useAuth } from '../auth';
import { Badge } from '../ui';
import Crud, { type Column } from './Crud';

export default function Suppliers() {
  const { can } = useAuth();
  const money$ = can('products.cost');
  const columns: Column[] = [
    { key: 'code', label: 'ID' }, { key: 'name', label: 'নাম' }, { key: 'company', label: 'প্রতিষ্ঠান' }, { key: 'phone', label: 'Phone' }, { key: 'location', label: 'ঠিকানা' }, { key: 'items', label: 'কী দেয়' },
    ...(money$ ? [
      { key: 'totalBought', label: 'মোট কেনা', num: true, render: (r: any) => money(r.totalBought) },
      { key: 'totalPaid', label: 'পরিশোধ', num: true, render: (r: any) => money(r.totalPaid) },
      { key: 'due', label: 'বাকি', num: true, render: (r: any) => (r.due > 0 ? <Badge kind="warn">{money(r.due)}</Badge> : money(0)) },
    ] : []),
  ];
  return <Crud title="Supplier" endpoint="/suppliers" perm="suppliers" columns={columns} searchKeys={['name', 'code', 'phone', 'company']}
    fields={[{ key: 'name', label: 'নাম', required: true }, { key: 'company', label: 'প্রতিষ্ঠান', half: true }, { key: 'phone', label: 'Phone', half: true }, { key: 'location', label: 'ঠিকানা' }, { key: 'items', label: 'কী পণ্য দেয়' }, { key: 'notes', label: 'নোট', type: 'textarea' }]} />;
}
