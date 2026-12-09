// সব permission এক জায়গায়। নতুন module এলে এখানে যোগ হবে — Owner role নিজে থেকেই সব পাবে।
export const PERMISSION_GROUPS: Record<string, { key: string; label: string }[]> = {
  Dashboard: [{ key: 'dashboard.view', label: 'Dashboard দেখা' }],
  Product: [
    { key: 'products.view', label: 'Product দেখা' },
    { key: 'products.cost', label: 'ক্রয় মূল্য ও লাভ দেখা' },
    { key: 'products.create', label: 'Product যোগ' },
    { key: 'products.edit', label: 'Product এডিট' },
    { key: 'products.delete', label: 'Product মোছা' },
  ],
  Stock: [
    { key: 'stock.view', label: 'Stock দেখা' },
    { key: 'stock.create', label: 'Stock in/out লেখা' },
    { key: 'stock.delete', label: 'Stock entry মোছা' },
  ],
  Supplier: [
    { key: 'suppliers.view', label: 'Supplier দেখা' },
    { key: 'suppliers.create', label: 'Supplier যোগ' },
    { key: 'suppliers.edit', label: 'Supplier এডিট' },
    { key: 'suppliers.delete', label: 'Supplier মোছা' },
  ],
  Customer: [
    { key: 'customers.view', label: 'Customer দেখা' },
    { key: 'customers.create', label: 'Customer যোগ' },
    { key: 'customers.edit', label: 'Customer এডিট' },
    { key: 'customers.delete', label: 'Customer মোছা' },
  ],
  Admin: [
    { key: 'users.manage', label: 'User ম্যানেজ' },
    { key: 'roles.manage', label: 'Role ও Permission ম্যানেজ' },
    { key: 'audit.view', label: 'Audit log দেখা' },
  ],
};
export const ALL_PERMISSIONS: string[] = Object.values(PERMISSION_GROUPS).flat().map((p) => p.key);

export const DEFAULT_ROLES: { name: string; permissions: string[] }[] = [
  { name: 'Owner', permissions: ALL_PERMISSIONS },
  {
    name: 'Manager',
    permissions: ALL_PERMISSIONS.filter((p) => !p.startsWith('users.') && !p.startsWith('roles.')),
  },
  {
    name: 'Order Entry',
    permissions: ['products.view', 'stock.view', 'customers.view', 'customers.create', 'customers.edit'],
  },
  { name: 'Packing', permissions: ['products.view', 'stock.view'] },
  {
    name: 'Accounts',
    permissions: ['dashboard.view', 'products.view', 'products.cost', 'stock.view', 'suppliers.view', 'customers.view'],
  },
  { name: 'Partner', permissions: ['products.view'] },
];
