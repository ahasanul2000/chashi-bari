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
  avgCost?: number; productId: number; productCode: string; productName: string; unit: string | null;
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
  method: string | null; supplier?: Ref; purchase?: { id: number; code: string } | null; createdBy?: string | null; createdAt?: string;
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
  blacklisted: boolean; notes: string | null; createdAt: string;
}
export interface Role { id: number; name: string; description: string | null; permissions: string[]; isOwner: boolean; userCount?: number }
export interface User {
  id: number; name: string; username: string; active: boolean; createdAt: string;
  roles: { id: number; name: string; isOwner: boolean }[]; warehouses: { id: number; name: string }[];
}
export interface PermGroup { key: string; label: string; items: { key: string; label: string; sensitive?: boolean }[] }
export interface AuditRow { id: number; userId: number | null; userName: string | null; method: string; path: string; body: unknown; statusCode: number; createdAt: string }
export interface CourierField { key: string; label: string; secret?: boolean }
export interface CourierProvider { key: string; label: string; fields: CourierField[] }
export interface CourierAccount {
  id: number; provider: string; providerLabel: string; name: string; active: boolean; isDefault: boolean;
  note: string | null; credentials: Record<string, string>; createdAt: string;
}
export interface Dashboard {
  products: number; variants: number; lowStock: number; outOfStock: number; customers: number; inTransit: number;
  attention: { id: number; sku: string; productName: string; variantName: string; onHand: number; minStock: number }[];
  stockValue?: number; supplierDue?: number; purchasesThisMonth?: { total: number; count: number };
}
