// সব permission এক জায়গায়। নতুন module এলে এখানে যোগ করুন — Owner role নিজে থেকেই সব পায়,
// অন্য role-এ admin Role screen থেকে দেবেন।
import type { Msg } from './common/i18n';
import { trm } from './common/i18n';

export interface PermissionDef { key: string; label: Msg; sensitive?: boolean }
export interface PermissionGroup { key: string; label: Msg; items: PermissionDef[] }

export const PERMISSION_GROUPS: PermissionGroup[] = [
  { key: 'dashboard', label: ['Dashboard', 'Dashboard'], items: [{ key: 'dashboard.view', label: ['Dashboard দেখা', 'View dashboard'] }] },
  {
    key: 'products', label: ['পণ্য', 'Products'], items: [
      { key: 'products.view', label: ['দেখা', 'View'] },
      { key: 'products.create', label: ['যোগ', 'Add'] },
      { key: 'products.edit', label: ['এডিট', 'Edit'] },
      { key: 'products.delete', label: ['মোছা', 'Delete'] },
      { key: 'products.cost', label: ['ক্রয় মূল্য, লাভ ও stock-এর দাম দেখা', 'See cost price, profit and stock value'], sensitive: true },
    ],
  },
  {
    key: 'stock', label: ['Stock', 'Stock'], items: [
      { key: 'stock.view', label: ['দেখা', 'View'] },
      { key: 'stock.adjust', label: ['শুরুর stock, নষ্ট ও adjust লেখা', 'Record opening stock, wastage and adjustments'] },
      { key: 'stock.allow_negative', label: ['Stock মাইনাসে নেওয়া', 'Allow negative stock'], sensitive: true },
    ],
  },
  {
    key: 'transfers', label: ['গুদাম Transfer', 'Warehouse transfers'], items: [
      { key: 'transfers.view', label: ['দেখা', 'View'] },
      { key: 'transfers.create', label: ['পাঠানো', 'Send'] },
      { key: 'transfers.receive', label: ['গ্রহণ করা', 'Receive'] },
      { key: 'transfers.cancel', label: ['বাতিল', 'Cancel'] },
    ],
  },
  {
    key: 'purchases', label: ['কেনা (Purchase)', 'Purchases'], items: [
      { key: 'purchases.view', label: ['দেখা', 'View'] },
      { key: 'purchases.create', label: ['লেখা', 'Record'] },
      { key: 'purchases.cancel', label: ['বাতিল', 'Cancel'] },
    ],
  },
  {
    key: 'suppliers', label: ['Supplier', 'Supplier'], items: [
      { key: 'suppliers.view', label: ['দেখা', 'View'] },
      { key: 'suppliers.create', label: ['যোগ', 'Add'] },
      { key: 'suppliers.edit', label: ['এডিট', 'Edit'] },
      { key: 'suppliers.delete', label: ['মোছা', 'Delete'] },
      { key: 'suppliers.pay', label: ['Payment দেওয়া ও বাতিল', 'Make and cancel payments'] },
      { key: 'suppliers.balance', label: ['বাকি ও লেনদেন দেখা', 'See dues and transactions'], sensitive: true },
    ],
  },
  {
    key: 'customers', label: ['Customer', 'Customer'], items: [
      { key: 'customers.view', label: ['দেখা', 'View'] },
      { key: 'customers.create', label: ['যোগ', 'Add'] },
      { key: 'customers.edit', label: ['এডিট', 'Edit'] },
      { key: 'customers.delete', label: ['মোছা', 'Delete'] },
      { key: 'customers.contact', label: ['ফোন ও ঠিকানা দেখা', 'See phone and address'], sensitive: true },
    ],
  },
  {
    key: 'settings', label: ['Settings', 'Settings'], items: [
      { key: 'settings.lists', label: ['তালিকা (category, unit, payment method…)', 'Lists (category, unit, payment method…)'] },
      { key: 'settings.business', label: ['ব্যবসার তথ্য ও invoice', 'Business info and invoice'] },
      { key: 'warehouses.manage', label: ['গুদাম', 'Warehouses'] },
      { key: 'couriers.manage', label: ['Courier account', 'Courier account'], sensitive: true },
    ],
  },
  {
    key: 'admin', label: ['Admin', 'Admin'], items: [
      { key: 'users.manage', label: ['Staff ম্যানেজ', 'Manage staff'] },
      { key: 'roles.manage', label: ['Role ও permission ম্যানেজ', 'Manage roles and permissions'], sensitive: true },
      { key: 'audit.view', label: ['Audit log দেখা', 'View audit log'], sensitive: true },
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

/** বর্তমান ভাষায় (X-Lang) permission তালিকা */
export const localizedPermissionGroups = () =>
  PERMISSION_GROUPS.map((g) => ({ ...g, label: trm(g.label), items: g.items.map((i) => ({ ...i, label: trm(i.label) })) }));
