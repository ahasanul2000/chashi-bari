import { api, money } from '../api';
import { useAuth } from '../auth';
import { useLoad, type Field } from '../ui';
import Crud, { type Column } from './Crud';

export default function Products() {
  const { can } = useAuth();
  const { data: suppliers } = useLoad(async () => (can('suppliers.view') ? (await api.get('/suppliers')).data : []));
  const cost = can('products.cost');
  const columns: Column[] = [
    { key: 'code', label: 'ID' }, { key: 'name', label: 'পণ্যের নাম' }, { key: 'category', label: 'Category' }, { key: 'unit', label: 'Unit' },
    ...(cost ? [{ key: 'buyPrice', label: 'ক্রয় মূল্য', num: true, render: (r: any) => money(r.buyPrice) }] : []),
    { key: 'sellPrice', label: 'বিক্রয় মূল্য', num: true, render: (r: any) => money(r.sellPrice) },
    ...(cost ? [{ key: 'profit', label: 'লাভ/পিস', num: true, render: (r: any) => `${money(r.profit)} (${Math.round(r.margin * 100)}%)` }] : []),
    { key: 'openingStock', label: 'শুরুর Stock', num: true }, { key: 'minStock', label: 'Minimum', num: true },
    { key: 'supplier', label: 'Supplier', render: (r: any) => r.supplier?.name ?? '—' },
  ];
  const fields: Field[] = [
    { key: 'name', label: 'পণ্যের নাম', required: true },
    { key: 'category', label: 'Category', half: true }, { key: 'unit', label: 'Unit (pcs/kg/L…)', half: true },
    ...(cost ? [{ key: 'buyPrice', label: 'ক্রয় মূল্য (৳)', type: 'number' as const, half: true }] : []),
    { key: 'sellPrice', label: 'বিক্রয় মূল্য (৳)', type: 'number', half: true },
    { key: 'openingStock', label: 'শুরুর Stock', type: 'number', half: true }, { key: 'minStock', label: 'Minimum Stock', type: 'number', half: true },
    { key: 'supplierId', label: 'মূল Supplier', type: 'select', options: (suppliers || []).map((s: any) => ({ value: s.id, label: `${s.code} — ${s.name}` })) },
    { key: 'notes', label: 'নোট', type: 'textarea' },
  ];
  return <Crud title="Product" endpoint="/products" perm="products" columns={columns} fields={fields} defaults={{ unit: 'pcs' }} toForm={(r) => ({ ...r, supplierId: r.supplier?.id ?? '' })} searchKeys={['name', 'code', 'category']} />;
}
