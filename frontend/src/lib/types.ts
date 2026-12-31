export interface Ref { id: number; name: string; code?: string }
export interface Lookup { id: number; type: string; label: string; sortOrder: number; active: boolean }
export interface Warehouse { id: number; code: string; name: string; address: string | null; active: boolean; isDefault: boolean }

export interface Variant {
  id: number; sku: string; name: string; barcode: string | null;
  sellPrice: number; wholesalePrice: number | null; avgCost?: number;
  weightGrams: number | null; minStock: number; sortOrder: number; active: boolean;
  onHand: number; reserved: number; available: number;
  warehouses: { id: number; name: string; onHand: number; reserved: number }[];
  margin?: number | null; stockValue?: number;
}
export interface Product {
  id: number; code: string; name: string; description: string | null; notes: string | null; active: boolean;
  category: { id: number; label: string } | null; unit: { id: number; label: string } | null;
  supplier: { id: number; name: string; code?: string } | null;
  variants: Variant[]; totalOnHand: number; lowStock: boolean; updatedAt: string;
}
export interface VariantHit {
  id: number; sku: string; variantName: string; barcode: string | null; sellPrice: number; wholesalePrice: number | null;
  avgCost?: number; productId: number; productCode: string; productName: string; unit: string | null; weightGrams?: number | null;
  onHand: number; reserved: number; available: number; label: string;
}
export interface StockRow {
  id: number; sku: string; variantName: string; productId: number; productCode: string; productName: string;
  category: string | null; unit: string | null; minStock: number; avgCost?: number;
  onHand: number; reserved: number; available: number; status: 'ok' | 'low' | 'out';
  byWarehouse: Record<string, number>; stockValue?: number;
}
export interface Movement {
  id: number; date: string; type: string; quantity: number; unitCost: number | null;
  refType: string | null; refId: number | null; refCode: string | null; note: string | null; createdAt: string;
  variantId: number; sku: string; variantName: string; productName: string;
  warehouseId: number; warehouseName: string; createdBy: string | null; value?: number;
}
export interface DocItem { id: number; quantity: number; unitCost?: number; unitPrice?: number; lineTotal?: number; landedUnitCost?: number; variant: { id: number; sku: string; name: string; productName: string } }
export interface Transfer {
  id: number; code: string; date: string; status: 'in_transit' | 'received' | 'cancelled'; note: string | null;
  createdAt: string; receivedAt: string | null; fromWarehouse: Ref; toWarehouse: Ref;
  createdBy: string | null; receivedBy: string | null; itemCount?: number; items?: DocItem[];
}
export interface SupplierPayment {
  id: number; code: string; date: string; amount: number; note: string | null; voidedAt: string | null; voidReason: string | null;
  account: string | null; supplier?: Ref; purchase?: { id: number; code: string } | null; createdBy?: string | null; createdAt?: string;
}
export interface Purchase {
  id: number; code: string; date: string; status: 'received' | 'cancelled'; supplierInvoiceNo: string | null; note: string | null;
  cancelReason: string | null; subtotal: number; discount: number; otherCost: number; total: number; paid?: number; due?: number;
  supplier: Ref; warehouse: Ref; createdBy: string | null; createdAt: string; itemCount?: number;
  items?: DocItem[]; payments?: SupplierPayment[];
}
export interface Supplier {
  id: number; code: string; name: string; company: string | null; phone: string | null; address: string | null;
  items: string | null; openingDue?: number; active: boolean; notes: string | null; createdAt: string;
  totalPurchased?: number; totalPaid?: number; lastPurchase?: string | null; due?: number;
}
export interface LedgerRow { kind: string; id?: number; code: string | null; date: string | null; debit: number; credit: number; balance: number; note: string | null }
export interface Customer {
  id: number; code: string; name: string; phone: string | null; district: string | null; address: string | null;
  source: { id: number; label: string } | null; customerType: { id: number; label: string } | null;
  blacklisted: boolean; notes: string | null; createdAt: string; creditLimit?: number | null; stats?: CustomerStats;
}
export interface Role { id: number; name: string; description: string | null; permissions: string[]; isOwner: boolean; userCount?: number }
export interface User {
  id: number; name: string; username: string; active: boolean; createdAt: string;
  roles: { id: number; name: string; isOwner: boolean }[]; warehouses: { id: number; name: string }[];
}
export interface PermGroup { key: string; label: string; items: { key: string; label: string; sensitive?: boolean }[] }
export interface AuditRow { id: number; userId: number | null; userName: string | null; method: string; path: string; body: unknown; statusCode: number; createdAt: string }
export interface CourierField { key: string; label: string; secret?: boolean }
export interface CourierOptionDef { key: string; label: string; type: 'bool' | 'text' | 'select'; choices?: { value: string; label: string }[]; default?: any }
export interface CourierProvider { key: string; label: string; api: boolean; fields: CourierField[]; options: CourierOptionDef[]; webhook: string | null }
export interface CourierAccount {
  id: number; provider: string; providerLabel: string; name: string; active: boolean; isDefault: boolean;
  note: string | null; credentials: Record<string, string>; createdAt: string;
  /** Phase 4 */
  options: Record<string, any>; hasApi: boolean; webhookPath: string | null; webhookToken: string | null; lastSyncAt: string | null;
}
export interface Dashboard {
  products: number; variants: number; lowStock: number; outOfStock: number; customers: number; transfersInTransit: number;
  attention: { id: number; sku: string; productName: string; variantName: string; onHand: number; minStock: number }[];
  stockValue?: number; supplierDue?: number; purchasesThisMonth?: { total: number; count: number };
  sales?: { todaySales: number; todayCount: number; monthSales: number; monthCount: number };
  pipeline?: Partial<Record<'pending' | 'confirmed' | 'packed' | 'shipped', { count: number; amount: number }>>;
  ordersToday?: number; returnPending?: number; courierAlerts?: number; trend?: { date: string; sales: number; orders: number }[];
  monthProfit?: { beforeExpenses: number; expenses: number; net: number }; expensesThisMonth?: number;
  accounts?: { id: number; name: string; type: string; balance: number }[]; courierDue?: number; inTransit?: { count: number; cod: number }; customerDue?: number;
}

// ───────── Phase 3: বিক্রি ও টাকা ─────────
export interface Account { id: number; name: string; type: 'cash' | 'mobile' | 'bank' | 'other'; number: string | null; active: boolean; isDefault: boolean; sortOrder?: number; note?: string | null; balance?: number; lastDate?: string | null }
export interface DeliveryZone { id: number; name: string; charge: number; baseWeightGrams: number; extraPerKg: number; sortOrder: number; active: boolean; isDefault: boolean }
export interface CourierOption { id: number; name: string; provider: string; isDefault: boolean; hasApi: boolean }
export interface OrderSettings { codAlertDays: number; riskReturns: number; defaultPackagingCost: number; requireAdvanceForRisky: boolean }

export type OrderChannel = 'online' | 'pos' | 'wholesale';
export type OrderStatus = 'pending' | 'confirmed' | 'packed' | 'shipped' | 'delivered' | 'partial' | 'returned' | 'cancelled' | 'completed';
export interface OrderItem {
  id: number; quantity: number; unitPrice: number; lineTotal: number; returnedQty: number; damagedQty: number; unitCost?: number | null;
  variant: { id: number; sku: string; name: string; productName: string; weightGrams: number | null; sellPrice: number; wholesalePrice: number | null };
}
export interface OrderEvent { id: number; from: string | null; to: string; note: string | null; user: string | null; at: string }
export interface CustomerPaymentRow {
  id: number; code: string; date: string; kind: 'receive' | 'refund'; amount: number; account: string | { id: number; name: string }; note: string | null;
  voidedAt: string | null; voidReason: string | null; customer?: { id: number; code: string; name: string } | null; order?: { id: number; code: string } | null; createdBy?: string | null; createdAt?: string;
}
export interface Order {
  id: number; code: string; channel: OrderChannel; status: OrderStatus; date: string; saleDate: string | null;
  customer: { id: number; code: string; name: string; blacklisted: boolean } | null;
  customerName: string | null; customerPhone: string | null; address: string | null; district: string | null;
  source: { id: number; label: string } | null; warehouse: { id: number; name: string }; zone: { id: number; name: string } | null;
  subtotal: number; deliveryCharge: number; discount: number; total: number; finalTotal: number | null; paid: number; due: number;
  courier: { id: number; name: string; provider: string } | null; trackingCode: string | null;
  /** Phase 4: courier API */
  consignmentId: string | null; courierStatus: string | null; courierMessage: string | null; courierStatusAt: string | null;
  /** নিজে থেকে মেলানো যায়নি — মানুষের দেখা দরকার */
  courierAlert: string | null; courierMeta: { area?: AreaPick | null; cod?: number; weightGrams?: number; trackingLink?: string } | null;
  codAmount: number | null; codCollected: number | null; courierCharge: number; codCharge: number; returnCharge: number; packagingCost: number;
  /** courier-এর কাছে পাওনা (মাইনাস = আমরা দেব) */
  courierNet: number; returnReceivedAt: string | null; shippedAt: string | null; closedAt: string | null;
  note: string | null; cancelReason: string | null; createdBy: string | null; createdAt: string; updatedAt: string; itemCount?: number;
  // শুধু বিস্তারিত (GET /orders/:id)
  items?: OrderItem[]; keptValue?: number; cogs?: number | null; profit?: number | null; damagedCost?: number;
  events?: OrderEvent[]; payments?: CustomerPaymentRow[]; payout?: { id: number; code: string; date: string } | null;
}
export interface CustomerStats { orders: number; delivered: number; returned: number; cancelled: number; spent: number; lastOrder: string | null; returnRate: number; risky: boolean; riskReturns: number; due?: number }
export interface Expense {
  id: number; code: string; date: string; amount: number; payee: string | null; note: string | null; voidedAt: string | null; voidReason: string | null;
  type: { id: number; label: string }; account: { id: number; name: string }; createdBy: string | null; createdAt: string;
}
export interface AccountEntryRow { id: number; date: string; kind: string; amount: number; refType: string | null; refId: number | null; refCode: string | null; note: string | null; createdAt: string; createdBy: string | null; balance: number }
export interface AccountTransfer { id: number; code: string; date: string; amount: number; fee: number; note: string | null; voidedAt: string | null; voidReason: string | null; fromAccount: { id: number; name: string }; toAccount: { id: number; name: string }; createdBy: string | null; createdAt: string }
export interface CodSummaryRow { id: number; name: string; provider: string; active: boolean; inTransit: number; inTransitCod: number; unsettled: number; receivable: number; oldestDate: string | null; overdue: number }
export interface UnsettledOrder { id: number; code: string; status: OrderStatus; saleDate: string; trackingCode: string | null; customerName: string | null; codAmount: number | null; codCollected: number | null; courierCharge: number; codCharge: number; returnCharge: number; net: number; age: number; overdue: boolean }
export interface CourierPayout { id: number; code: string; date: string; amount: number; reference: string | null; note: string | null; voidedAt: string | null; voidReason: string | null; courier: { id: number; name: string }; account: { id: number; name: string }; createdBy: string | null; createdAt: string; itemCount?: number; items?: { id: number; amount: number; order: { id: number; code: string; status: OrderStatus; trackingCode: string | null; customerName: string | null; saleDate: string | null } }[] }

// ───────── Phase 4: Courier API ও SMS ─────────
/** Pathao: { city, zone, area }; RedX: { area } — প্রতিটা { id, name } */
export type AreaPick = Record<string, { id: number | string; name: string } | null>;
export interface AreaLevel { key: string; label: [string, string]; required: boolean; parent?: string }
export interface CourierLocation { id: number | string; name: string; extra?: Record<string, any> }
export type ParcelState = 'pending' | 'in_transit' | 'hold' | 'delivered' | 'partial' | 'returned' | 'cancelled' | 'unknown';
/** POST /couriers/prepare */
export interface SendPrepare {
  courier: { id: number; name: string; provider: string }; areaLevels: AreaLevel[];
  rows: { id: number; code: string; status: OrderStatus; customerName: string | null; customerPhone: string | null; address: string | null; district: string | null; cod: number; weightGrams: number; area: AreaPick | null; alreadySent: boolean; problem: string | null }[];
}
/** POST /couriers/send */
export interface SendResult { done: number; failed: number; results: { id: number; code?: string; ok: boolean; trackingCode?: string; consignmentId?: string; error?: string; field?: string }[] }
/** GET /couriers/events?orderId= */
export interface CourierEventRow { id: number; source: 'api' | 'webhook' | 'poll' | 'manual'; rawStatus: string | null; status: ParcelState | null; statusLabel: string | null; message: string | null; codAmount: number | null; charge: number | null; action: string | null; error: string | null; at: string }
/** POST /couriers/refresh/:orderId */
export interface RefreshResult { action: string; status: OrderStatus; courierStatus: string | null; courierMessage: string | null; courierAlert: string | null; state: ParcelState }
export interface SyncResult { checked: number; changed: number; errors: number; busy?: boolean }
export interface CourierPaymentSummary { id: string; date: string | null; amount: number; count?: number | null }
/** GET /couriers/:id/payments/:pid এবং POST /couriers/:id/match */
export interface MatchLine { consignmentId?: string | null; trackingCode?: string | null; invoice?: string | null; cod?: number; charge?: number; amount?: number; order: { id: number; code: string; status: OrderStatus; customerName: string | null; settled: boolean } | null }

export type SmsEvent = 'order_confirmed' | 'order_shipped' | 'order_delivered' | 'order_returned';
export interface SmsProviderDef { key: string; label: string; hasBalance: boolean; fields: { key: string; label: string; secret?: boolean; required?: boolean; placeholder?: string }[] }
/** GET /sms/settings */
export interface SmsSettings { enabled: boolean; provider: string; events: Record<SmsEvent, { on: boolean; text: string }>; creds: Record<string, string>; savedCreds: Record<string, Record<string, string>>; providers: SmsProviderDef[]; defaults: Record<SmsEvent, string> }
export interface SmsLogRow { id: number; phone: string; message: string; event: SmsEvent | 'manual' | 'test'; status: 'queued' | 'sending' | 'sent' | 'failed'; provider: string; parts: number; error: string | null; createdAt: string; order: { id: number; code: string } | null; createdBy: string | null }
export interface SmsPreview { message: string; unicode: boolean; length: number; parts: number; sampleOrder: string | null }
