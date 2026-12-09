// সব permission এক জায়গায়। নতুন module এলে এখানে যোগ করুন — Owner role নিজে থেকেই সব পায়,
// অন্য role-এ admin Role screen থেকে দেবেন।
export interface PermissionDef { key: string; label: string; sensitive?: boolean }
export interface PermissionGroup { key: string; label: string; items: PermissionDef[] }

export const PERMISSION_GROUPS: PermissionGroup[] = [
  { key: 'dashboard', label: 'Dashboard', items: [{ key: 'dashboard.view', label: 'Dashboard দেখা' }] },
  {
    key: 'products', label: 'পণ্য', items: [
      { key: 'products.view', label: 'দেখা' },
      { key: 'products.create', label: 'যোগ' },
      { key: 'products.edit', label: 'এডিট' },
      { key: 'products.delete', label: 'মোছা' },
      { key: 'products.cost', label: 'ক্রয় মূল্য, লাভ ও stock-এর দাম দেখা', sensitive: true },
    ],
  },
  {
    key: 'stock', label: 'Stock', items: [
      { key: 'stock.view', label: 'দেখা' },
      { key: 'stock.adjust', label: 'শুরুর stock, নষ্ট ও adjust লেখা' },
      { key: 'stock.allow_negative', label: 'Stock মাইনাসে নেওয়া', sensitive: true },
    ],
  },
  {
    key: 'transfers', label: 'গুদাম Transfer', items: [
      { key: 'transfers.view', label: 'দেখা' },
      { key: 'transfers.create', label: 'পাঠানো' },
      { key: 'transfers.receive', label: 'গ্রহণ করা' },
      { key: 'transfers.cancel', label: 'বাতিল' },
    ],
  },
  {
    key: 'purchases', label: 'কেনা (Purchase)', items: [
      { key: 'purchases.view', label: 'দেখা' },
      { key: 'purchases.create', label: 'লেখা' },
      { key: 'purchases.cancel', label: 'বাতিল' },
    ],
  },
  {
    key: 'suppliers', label: 'Supplier', items: [
      { key: 'suppliers.view', label: 'দেখা' },
      { key: 'suppliers.create', label: 'যোগ' },
      { key: 'suppliers.edit', label: 'এডিট' },
      { key: 'suppliers.delete', label: 'মোছা' },
      { key: 'suppliers.pay', label: 'Payment দেওয়া ও বাতিল' },
      { key: 'suppliers.balance', label: 'বাকি ও লেনদেন দেখা', sensitive: true },
    ],
  },
  {
    key: 'customers', label: 'Customer', items: [
      { key: 'customers.view', label: 'দেখা' },
      { key: 'customers.create', label: 'যোগ' },
      { key: 'customers.edit', label: 'এডিট' },
      { key: 'customers.delete', label: 'মোছা' },
      { key: 'customers.contact', label: 'ফোন ও ঠিকানা দেখা', sensitive: true },
    ],
  },
  {
    key: 'settings', label: 'Settings', items: [
      { key: 'settings.lists', label: 'তালিকা (category, unit, payment method…)' },
      { key: 'settings.business', label: 'ব্যবসার তথ্য ও invoice' },
      { key: 'warehouses.manage', label: 'গুদাম' },
      { key: 'couriers.manage', label: 'Courier account', sensitive: true },
    ],
  },
  {
    key: 'admin', label: 'Admin', items: [
      { key: 'users.manage', label: 'Staff ম্যানেজ' },
      { key: 'roles.manage', label: 'Role ও permission ম্যানেজ', sensitive: true },
      { key: 'audit.view', label: 'Audit log দেখা', sensitive: true },
    ],
  },
];

export const ALL_PERMISSIONS: string[] = PERMISSION_GROUPS.flatMap((g) => g.items.map((p) => p.key));

const all = (prefix: string) => ALL_PERMISSIONS.filter((p) => p.startsWith(prefix + '.'));

/** শুধু প্রথমবার seed-এ তৈরি হয়; পরে admin যা খুশি বদলাতে পারেন */
export const DEFAULT_ROLES: { name: string; description: string; permissions: string[]; isOwner?: boolean }[] = [
  { name: 'Owner', description: 'মালিক — সব অনুমতি', permissions: [], isOwner: true },
  {
    name: 'Manager', description: 'Staff ও role ছাড়া সব',
    permissions: ALL_PERMISSIONS.filter((p) => !['users.manage', 'roles.manage', 'couriers.manage'].includes(p)),
  },
  { name: 'Order Entry', description: 'অর্ডার নেওয়া ও customer', permissions: ['products.view', 'stock.view', ...all('customers').filter((p) => p !== 'customers.delete')] },
  { name: 'Packing', description: 'Stock দেখা ও গুদামের কাজ', permissions: ['products.view', 'stock.view', 'transfers.view', 'transfers.receive'] },
  {
    name: 'Accounts', description: 'হিসাব, supplier payment, report',
    permissions: ['dashboard.view', 'products.view', 'products.cost', 'stock.view', 'purchases.view', ...all('suppliers').filter((p) => p !== 'suppliers.delete'), 'customers.view'],
  },
];
