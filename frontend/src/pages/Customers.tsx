import Crud from './Crud';

export default function Customers() {
  return <Crud title="Customer" endpoint="/customers" perm="customers" searchKeys={['name', 'code', 'phone', 'district']}
    columns={[{ key: 'code', label: 'ID' }, { key: 'name', label: 'নাম' }, { key: 'phone', label: 'Phone' }, { key: 'district', label: 'জেলা' }, { key: 'address', label: 'ঠিকানা' }, { key: 'source', label: 'কোথা থেকে' }]}
    fields={[{ key: 'name', label: 'নাম', required: true }, { key: 'phone', label: 'Phone', half: true }, { key: 'district', label: 'জেলা', half: true }, { key: 'address', label: 'পূর্ণ ঠিকানা', type: 'textarea' },
      { key: 'source', label: 'কোথা থেকে এল', type: 'select', options: ['Facebook', 'Website', 'WhatsApp', 'দোকানে', 'Reference'].map((x) => ({ value: x, label: x })) }, { key: 'notes', label: 'নোট', type: 'textarea' }]} />;
}
