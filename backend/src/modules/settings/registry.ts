import type { Msg } from '../../common/i18n';
// Dynamic তালিকার ধরন। নতুন ধরন লাগলে এখানে এক লাইন যোগ করলেই Settings-এ চলে আসবে।
export const LOOKUP_TYPES: { type: string; label: Msg; defaults: string[] }[] = [
  { type: 'category', label: ['পণ্যের Category', 'Product category'], defaults: ['ঘি', 'তেল', 'মধু', 'চাল', 'আটা', 'ডাল', 'মশলা', 'খেজুর', 'বাদাম', 'অন্যান্য'] },
  { type: 'unit', label: ['Unit', 'Unit'], defaults: ['pcs', 'kg', 'gram', 'litre', 'ml', 'packet', 'jar', 'box'] },
  { type: 'expense_type', label: ['খরচের ধরন', 'Expense type'], defaults: ['অফিস ভাড়া', 'বেতন', 'Facebook Ads', 'Packaging', 'বিদ্যুৎ ও ইন্টারনেট', 'যাতায়াত', 'অন্যান্য'] },
  { type: 'order_source', label: ['অর্ডার কোথা থেকে', 'Order source'], defaults: ['Facebook', 'WhatsApp', 'ফোন', 'Website', 'দোকানে', 'Reference'] },
  { type: 'customer_type', label: ['Customer-এর ধরন', 'Customer type'], defaults: ['সাধারণ', 'দোকানদার (Wholesale)', 'Corporate'] },
];

/** Courier provider: Phase 4-এ প্রতিটার adapter আসবে। credential field গুলো এখান থেকে form-এ দেখানো হয় */
export interface CourierOptionDef { key: string; label: Msg; type: 'bool' | 'text' | 'select'; choices?: { value: string; label: Msg }[]; default?: any }
export const COURIER_PROVIDERS: { key: string; label: Msg; api: boolean; fields: { key: string; label: string; secret?: boolean }[]; options: CourierOptionDef[]; webhook: Msg | null }[] = [
  {
    key: 'steadfast', label: ['Steadfast', 'Steadfast'], api: true,
    fields: [{ key: 'apiKey', label: 'API Key', secret: true }, { key: 'secretKey', label: 'Secret Key', secret: true }],
    options: [],
    webhook: ['Steadfast panel → API → Webhook: Callback URL-এ নিচের URL আর Auth token-এ নিচের token দিন।', 'Steadfast panel → API → Webhook: paste the URL below as the Callback URL and the token as the Auth token.'],
  },
  {
    key: 'pathao', label: ['Pathao', 'Pathao'], api: true, fields: [
      { key: 'clientId', label: 'Client ID' }, { key: 'clientSecret', label: 'Client Secret', secret: true },
      { key: 'username', label: 'Merchant email' }, { key: 'password', label: 'Password', secret: true }, { key: 'storeId', label: 'Store ID' },
    ],
    options: [
      { key: 'sandbox', label: ['Sandbox (পরীক্ষা)', 'Sandbox (testing)'], type: 'bool', default: false },
      { key: 'deliveryType', label: ['Delivery-র ধরন', 'Delivery type'], type: 'select', default: '48', choices: [{ value: '48', label: ['সাধারণ (Normal)', 'Normal'] }, { value: '12', label: ['On demand', 'On demand'] }] },
      { key: 'itemType', label: ['পণ্যের ধরন', 'Item type'], type: 'select', default: '2', choices: [{ value: '2', label: ['Parcel', 'Parcel'] }, { value: '1', label: ['Document', 'Document'] }] },
    ],
    webhook: ['Pathao merchant panel → Developer API → Webhook: Callback URL-এ নিচের URL আর Secret-এ নিচের token দিন।', 'Pathao merchant panel → Developer API → Webhook: paste the URL below as the Callback URL and the token as the Secret.'],
  },
  {
    key: 'redx', label: ['RedX', 'RedX'], api: true, fields: [{ key: 'apiToken', label: 'API Token', secret: true }],
    options: [
      { key: 'sandbox', label: ['Sandbox (পরীক্ষা)', 'Sandbox (testing)'], type: 'bool', default: false },
      { key: 'pickupStoreId', label: ['Pickup store ID (ঐচ্ছিক)', 'Pickup store ID (optional)'], type: 'text' },
    ],
    webhook: ['RedX-কে (merchant support) নিচের URL-টা webhook হিসেবে বসাতে বলুন।', 'Ask RedX merchant support to set the URL below as your webhook.'],
  },
  { key: 'manual', label: ['অন্যান্য (হাতে tracking)', 'Other (manual tracking)'], api: false, fields: [], options: [], webhook: null },
];

export const DEFAULT_SETTINGS: Record<string, any> = {
  business: { name: 'হেঁশেল ঘর (Heshel Ghor)', phone: '', email: '', address: '', website: '', logo: null },
  invoice: { paperSize: 'A5', footerNote: 'ধন্যবাদ! আবার আসবেন।', showSku: true, showCustomerPhone: true, showLogo: true },
  orders: { codAlertDays: 7, riskReturns: 2, defaultPackagingCost: 0, requireAdvanceForRisky: false },
};
