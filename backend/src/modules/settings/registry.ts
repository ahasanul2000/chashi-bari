import type { Msg } from '../../common/i18n';
// Dynamic তালিকার ধরন। নতুন ধরন লাগলে এখানে এক লাইন যোগ করলেই Settings-এ চলে আসবে।
export const LOOKUP_TYPES: { type: string; label: Msg; defaults: string[] }[] = [
  { type: 'category', label: ['পণ্যের Category', 'Product category'], defaults: ['ঘি', 'তেল', 'মধু', 'চাল', 'আটা', 'ডাল', 'মশলা', 'খেজুর', 'বাদাম', 'অন্যান্য'] },
  { type: 'unit', label: ['Unit', 'Unit'], defaults: ['pcs', 'kg', 'gram', 'litre', 'ml', 'packet', 'jar', 'box'] },
  { type: 'payment_method', label: ['Payment method', 'Payment method'], defaults: ['Cash', 'bKash', 'Nagad', 'Rocket', 'Bank'] },
  { type: 'expense_type', label: ['খরচের ধরন', 'Expense type'], defaults: ['অফিস ভাড়া', 'বেতন', 'Facebook Ads', 'Packaging', 'বিদ্যুৎ ও ইন্টারনেট', 'যাতায়াত', 'অন্যান্য'] },
  { type: 'order_source', label: ['অর্ডার কোথা থেকে', 'Order source'], defaults: ['Facebook', 'WhatsApp', 'ফোন', 'Website', 'দোকানে', 'Reference'] },
  { type: 'customer_type', label: ['Customer-এর ধরন', 'Customer type'], defaults: ['সাধারণ', 'দোকানদার (Wholesale)', 'Corporate'] },
];

/** Courier provider: Phase 4-এ প্রতিটার adapter আসবে। credential field গুলো এখান থেকে form-এ দেখানো হয় */
export const COURIER_PROVIDERS: { key: string; label: Msg; fields: { key: string; label: string; secret?: boolean }[] }[] = [
  { key: 'steadfast', label: ['Steadfast', 'Steadfast'], fields: [{ key: 'apiKey', label: 'API Key', secret: true }, { key: 'secretKey', label: 'Secret Key', secret: true }] },
  {
    key: 'pathao', label: ['Pathao', 'Pathao'], fields: [
      { key: 'clientId', label: 'Client ID' }, { key: 'clientSecret', label: 'Client Secret', secret: true },
      { key: 'username', label: 'Merchant email' }, { key: 'password', label: 'Password', secret: true }, { key: 'storeId', label: 'Store ID' },
    ],
  },
  { key: 'redx', label: ['RedX', 'RedX'], fields: [{ key: 'apiToken', label: 'API Token', secret: true }] },
  { key: 'manual', label: ['অন্যান্য (হাতে tracking)', 'Other (manual tracking)'], fields: [] },
];

export const DEFAULT_SETTINGS: Record<string, any> = {
  business: { name: 'Chashi Bari', phone: '', email: '', address: '', website: '', logo: null },
  invoice: { paperSize: 'A5', footerNote: 'ধন্যবাদ! আবার আসবেন।', showSku: true, showCustomerPhone: true, showLogo: true },
};
