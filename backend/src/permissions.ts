// সব permission এক জায়গায়। নতুন module এলে এখানে যোগ করুন — Owner role নিজে থেকেই সব পায়,
// অন্য role-এ admin Role screen থেকে দেবেন।
import type { Msg } from './common/i18n';
import { trm } from './common/i18n';

export interface PermissionDef { key: string; label: Msg; sensitive?: boolean }
export interface PermissionGroup { key: string; label: Msg; items: PermissionDef[] }

export const PERMISSION_GROUPS: PermissionGroup[] = [
  { key: 'dashboard', label: ['Dashboard', 'Dashboard'], items: [{ key: 'dashboard.view', label: ['Dashboard দেখা', 'View dashboard'] }] },
  {
    key: 'orders', label: ['অনলাইন অর্ডার', 'Online orders'], items: [
      { key: 'orders.view', label: ['দেখা', 'View'] },
      { key: 'orders.create', label: ['অর্ডার নেওয়া', 'Take orders'] },
      { key: 'orders.edit', label: ['Ship-এর আগে বদলানো', 'Edit before shipping'] },
      { key: 'orders.process', label: ['Confirm, pack, ship, delivered/return', 'Confirm, pack, ship, deliver/return'] },
      { key: 'orders.cancel', label: ['বাতিল ও বিক্রি ফেরত', 'Cancel orders and sales'] },
      { key: 'orders.courier', label: ['Courier-এ parcel পাঠানো ও status আনা', 'Send parcels to couriers and refresh status'] },
    ],
  },
  {
    key: 'sms', label: ['SMS', 'SMS'], items: [
      { key: 'sms.view', label: ['পাঠানো SMS দেখা', 'See sent SMS'] },
      { key: 'sms.send', label: ['Customer-কে হাতে SMS পাঠানো', 'Send SMS to customers by hand'] },
    ],
  },
  {
    key: 'sales', label: ['দোকান ও Wholesale বিক্রি', 'Shop and wholesale sales'], items: [
      { key: 'pos.sell', label: ['দোকানে বিক্রি (POS)', 'Shop sale (POS)'] },
      { key: 'wholesale.sell', label: ['Wholesale ও বাকিতে বিক্রি', 'Wholesale and credit sales'] },
      { key: 'sales.discount', label: ['দাম কমানো ও discount', 'Change prices and give discounts'] },
      { key: 'sales.credit_override', label: ['বাকির সীমা পার হলেও বিক্রি', 'Sell beyond the credit limit'], sensitive: true },
    ],
  },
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
      { key: 'customers.balance', label: ['বাকি ও লেনদেন দেখা', 'See dues and transactions'], sensitive: true },
      { key: 'customers.pay', label: ['টাকা নেওয়া ও ফেরত', 'Receive and refund payments'] },
    ],
  },
  {
    key: 'cod', label: ['COD ও Courier হিসাব', 'COD and courier settlement'], items: [
      { key: 'cod.view', label: ['Courier-এর কাছে পাওনা দেখা', 'See money held by couriers'], sensitive: true },
      { key: 'cod.payout', label: ['Courier payout লেখা ও বাতিল', 'Record and void courier payouts'] },
    ],
  },
  {
    key: 'expenses', label: ['খরচ', 'Expenses'], items: [
      { key: 'expenses.view', label: ['দেখা', 'View'] },
      { key: 'expenses.create', label: ['লেখা', 'Record'] },
      { key: 'expenses.void', label: ['বাতিল', 'Void'] },
    ],
  },
  {
    key: 'accounts', label: ['টাকার Account', 'Money accounts'], items: [
      { key: 'accounts.view', label: ['Balance ও লেনদেন দেখা', 'See balances and transactions'], sensitive: true },
      { key: 'accounts.manage', label: ['Account যোগ, transfer ও সমন্বয়', 'Add accounts, transfer and adjust'], sensitive: true },
    ],
  },
  {
    key: 'reports', label: ['Report', 'Reports'], items: [
      { key: 'reports.sales', label: ['বিক্রি ও courier report', 'Sales and courier reports'] },
      { key: 'reports.profit', label: ['লাভ-ক্ষতি', 'Profit and loss'], sensitive: true },
    ],
  },
  {
    key: 'settings', label: ['Settings', 'Settings'], items: [
      { key: 'settings.lists', label: ['তালিকা (category, unit, payment method…)', 'Lists (category, unit, payment method…)'] },
      { key: 'settings.business', label: ['ব্যবসার তথ্য, invoice ও অর্ডারের নিয়ম', 'Business info, invoice and order rules'] },
      { key: 'settings.delivery', label: ['Delivery এলাকা ও charge', 'Delivery zones and charges'] },
      { key: 'warehouses.manage', label: ['গুদাম', 'Warehouses'] },
      { key: 'couriers.manage', label: ['Courier account', 'Courier account'], sensitive: true },
      { key: 'settings.sms', label: ['SMS gateway ও message', 'SMS gateway and messages'], sensitive: true },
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
    permissions: ALL_PERMISSIONS.filter((p) => !['users.manage', 'roles.manage', 'couriers.manage', 'settings.sms'].includes(p)),
  },
  { name: 'Order Entry', description: 'অর্ডার নেওয়া ও customer', permissions: ['products.view', 'stock.view', 'orders.view', 'orders.create', 'orders.edit', 'customers.view', 'customers.create', 'customers.edit', 'customers.contact', 'sms.view', 'sms.send'] },
  { name: 'Packing', description: 'অর্ডার pack ও ship, গুদামের কাজ', permissions: ['products.view', 'stock.view', 'orders.view', 'orders.process', 'orders.courier', 'transfers.view', 'transfers.receive'] },
  { name: 'Shop', description: 'দোকানে বিক্রি', permissions: ['products.view', 'stock.view', 'pos.sell', 'customers.view', 'customers.create', 'customers.contact', 'customers.pay'] },
  {
    name: 'Accounts', description: 'হিসাব, supplier payment, report',
    permissions: ['dashboard.view', 'products.view', 'products.cost', 'stock.view', 'purchases.view', ...all('suppliers').filter((p) => p !== 'suppliers.delete'),
      'customers.view', 'customers.balance', 'customers.pay', 'orders.view', ...all('cod'), ...all('expenses'), ...all('accounts'), ...all('reports')],
  },
];

/** বর্তমান ভাষায় (X-Lang) permission তালিকা */
export const localizedPermissionGroups = () =>
  PERMISSION_GROUPS.map((g) => ({ ...g, label: trm(g.label), items: g.items.map((i) => ({ ...i, label: trm(i.label) })) }));
