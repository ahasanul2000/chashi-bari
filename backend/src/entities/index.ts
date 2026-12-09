import {
  Check, Column, CreateDateColumn, Entity, Index, JoinTable, ManyToMany, ManyToOne, OneToMany, PrimaryColumn, PrimaryGeneratedColumn, Unique, UpdateDateColumn,
} from 'typeorm';

// numeric কলাম JS number হিসেবে পড়া হয় (pg string ফেরত দেয়)
const numT = { to: (v: any) => v, from: (v: any) => (v === null || v === undefined ? null : Number(v)) };
/** টাকা: ১৪ অঙ্ক, ২ দশমিক */
const money = { type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numT } as const;
/** পরিমাণ: kg/L-এর জন্য ৩ দশমিক */
const qty = { type: 'numeric', precision: 14, scale: 3, default: 0, transformer: numT } as const;
/** গড় ক্রয় মূল্য: ৪ দশমিক, যাতে বারবার গড় করলে ভুল না জমে */
const cost = { type: 'numeric', precision: 14, scale: 4, default: 0, transformer: numT } as const;

// ───────────────────────── Users & access ─────────────────────────

@Entity()
export class Role {
  @PrimaryGeneratedColumn() id: number;
  @Column({ unique: true }) name: string;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column('text', { array: true, default: '{}' }) permissions: string[];
  /** Owner: সব permission পায়, মোছা বা বদলানো যায় না */
  @Column({ default: false }) isOwner: boolean;
  @CreateDateColumn() createdAt: Date;
}

@Entity()
export class User {
  @PrimaryGeneratedColumn() id: number;
  @Column() name: string;
  @Index({ unique: true }) @Column() username: string;
  @Column({ select: false }) passwordHash: string;
  @ManyToMany(() => Role, { eager: true }) @JoinTable({ name: 'user_roles' }) roles: Role[];
  /** খালি = সব গুদাম। নইলে শুধু এই গুদামগুলোর data দেখবে ও লিখবে */
  @ManyToMany(() => Warehouse, { eager: true }) @JoinTable({ name: 'user_warehouses' }) warehouses: Warehouse[];
  @Column({ default: true }) active: boolean;
  @CreateDateColumn() createdAt: Date;
}

@Entity()
export class AuditLog {
  @PrimaryGeneratedColumn() id: number;
  @Index() @Column({ type: 'int', nullable: true }) userId: number | null;
  @Column({ type: 'varchar', nullable: true }) userName: string | null;
  @Column() method: string;
  @Column() path: string;
  @Column({ type: 'jsonb', nullable: true }) body: any;
  @Column({ type: 'int', nullable: true }) statusCode: number | null;
  @Index() @CreateDateColumn() createdAt: Date;
}

/** ধারাবাহিক নম্বর (PU-2612-0001)। এক transaction-এ বাড়ানো হয়, তাই দুজন একসাথে একই নম্বর পায় না */
@Entity()
export class Sequence {
  @PrimaryColumn() key: string;
  @Column({ type: 'int', default: 0 }) value: number;
}

// ───────────────────────── Settings ─────────────────────────

/** Dynamic তালিকা: category, unit, payment method, খরচের ধরন ইত্যাদি */
@Entity()
@Unique(['type', 'label'])
export class Lookup {
  @PrimaryGeneratedColumn() id: number;
  @Index() @Column() type: string;
  @Column() label: string;
  @Column({ type: 'int', default: 0 }) sortOrder: number;
  @Column({ default: true }) active: boolean;
}

@Entity()
export class Setting {
  @PrimaryColumn() key: string;
  @Column({ type: 'jsonb' }) value: any;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity()
export class CourierAccount {
  @PrimaryGeneratedColumn() id: number;
  /** steadfast | pathao | redx | manual — providers.ts-এ তালিকা */
  @Column() provider: string;
  @Column() name: string;
  /** AES-256-GCM দিয়ে encrypt করা JSON; API কখনো পুরোটা ফেরত দেয় না */
  @Column({ type: 'text', nullable: true, select: false }) credentials: string | null;
  @Column({ default: true }) active: boolean;
  @Column({ default: false }) isDefault: boolean;
  @Column({ type: 'text', nullable: true }) note: string | null;
  /** গোপন নয় এমন বাড়তি settings: sandbox, Pathao store/delivery type, RedX pickup store ইত্যাদি */
  @Column({ type: 'jsonb', default: {} }) options: Record<string, any>;
  /** Webhook URL-এর গোপন অংশ: এটা জানলে তবেই status পাঠানো যায় */
  @Index({ unique: true }) @Column({ type: 'varchar', length: 64, nullable: true, select: false }) webhookToken: string | null;
  /** শেষবার courier থেকে status আনা হলো কখন */
  @Column({ type: 'timestamptz', nullable: true }) lastSyncAt: Date | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

// ───────────────────────── Catalog ─────────────────────────

@Entity()
export class Warehouse {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string;
  @Column() name: string;
  @Column({ type: 'text', nullable: true }) address: string | null;
  @Column({ default: true }) active: boolean;
  @Column({ default: false }) isDefault: boolean;
  @CreateDateColumn() createdAt: Date;
}

@Entity()
export class Supplier {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string;
  @Column() name: string;
  @Column({ type: 'varchar', nullable: true }) company: string | null;
  @Column({ type: 'varchar', nullable: true }) phone: string | null;
  @Column({ type: 'text', nullable: true }) address: string | null;
  @Column({ type: 'text', nullable: true }) items: string | null;
  /** System শুরুর আগের বাকি */
  @Column(money) openingDue: number;
  @Column({ default: true }) active: boolean;
  @Column({ type: 'text', nullable: true }) notes: string | null;
  @CreateDateColumn() createdAt: Date;
}

@Entity()
export class Product {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string;
  @Column() name: string;
  @ManyToOne(() => Lookup, { nullable: true, eager: true, onDelete: 'SET NULL' }) category: Lookup | null;
  @ManyToOne(() => Lookup, { nullable: true, eager: true, onDelete: 'SET NULL' }) unit: Lookup | null;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @ManyToOne(() => Supplier, { nullable: true, onDelete: 'SET NULL' }) supplier: Supplier | null;
  @OneToMany(() => ProductVariant, (v) => v.product) variants: ProductVariant[];
  @Column({ default: true }) active: boolean;
  @Column({ type: 'text', nullable: true }) notes: string | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

/** একটা পণ্যের size: ঘি ২৫০ গ্রাম, ৫০০ গ্রাম, ১ কেজি। দাম ও stock variant অনুযায়ী */
@Entity()
export class ProductVariant {
  @PrimaryGeneratedColumn() id: number;
  @ManyToOne(() => Product, (p) => p.variants, { nullable: false, onDelete: 'CASCADE' }) product: Product;
  @Index({ unique: true }) @Column() sku: string;
  /** যেমন "৫০০ গ্রাম"। একটাই size হলে খালি */
  @Column({ type: 'varchar', default: '' }) name: string;
  @Index({ unique: true, where: '"barcode" IS NOT NULL' }) @Column({ type: 'varchar', nullable: true }) barcode: string | null;
  @Column(money) sellPrice: number;
  @Column({ ...money, nullable: true, default: null }) wholesalePrice: number | null;
  /** গড় ক্রয় মূল্য (weighted average) — stock ledger থেকে নিজে থেকে বদলায় */
  @Column(cost) avgCost: number;
  @Column({ type: 'int', nullable: true }) weightGrams: number | null;
  @Column(qty) minStock: number;
  @Column({ type: 'int', default: 0 }) sortOrder: number;
  @Column({ default: true }) active: boolean;
  @CreateDateColumn() createdAt: Date;
}

// ───────────────────────── Inventory ─────────────────────────

export const MOVEMENT_TYPES = ['opening', 'purchase', 'purchase_cancel', 'wastage', 'adjust', 'transfer_out', 'transfer_in', 'sale', 'sale_return'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** Stock-এর আসল হিসাব: প্রতিটা আসা-যাওয়া এক সারি। quantity চিহ্নসহ (+ আসা, − যাওয়া) */
@Entity()
@Index(['variant', 'warehouse'])
export class StockMovement {
  @PrimaryGeneratedColumn() id: number;
  @Index() @Column({ type: 'date' }) date: string;
  @Column({ type: 'varchar' }) type: MovementType;
  @ManyToOne(() => ProductVariant, { nullable: false, onDelete: 'RESTRICT' }) variant: ProductVariant;
  @ManyToOne(() => Warehouse, { nullable: false, onDelete: 'RESTRICT' }) warehouse: Warehouse;
  @Column(qty) quantity: number;
  /** এই চলাচলের প্রতি ইউনিট খরচ (আসায় কেনা দাম, যাওয়ায় তখনকার গড়) */
  @Column(cost) unitCost: number;
  /** কোন কাগজ থেকে: purchase / transfer / adjustment */
  @Column({ type: 'varchar', nullable: true }) refType: string | null;
  @Column({ type: 'int', nullable: true }) refId: number | null;
  @Column({ type: 'varchar', nullable: true }) refCode: string | null;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' }) createdBy: User | null;
  @CreateDateColumn() createdAt: Date;
}

/** এখন কত আছে — ledger-এর যোগফল, দ্রুত পড়ার জন্য। শুধু StockService বদলায় */
@Entity()
@Unique(['variant', 'warehouse'])
export class StockLevel {
  @PrimaryGeneratedColumn() id: number;
  @ManyToOne(() => ProductVariant, { nullable: false, onDelete: 'CASCADE' }) variant: ProductVariant;
  @ManyToOne(() => Warehouse, { nullable: false, onDelete: 'CASCADE' }) warehouse: Warehouse;
  @Column(qty) onHand: number;
  /** Confirmed অর্ডারে আটকে রাখা (Phase 3) */
  @Column(qty) reserved: number;
}

@Entity()
@Check(`"fromWarehouseId" <> "toWarehouseId"`)
export class StockTransfer {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string;
  @Column({ type: 'date' }) date: string;
  @ManyToOne(() => Warehouse, { nullable: false, eager: true }) fromWarehouse: Warehouse;
  @ManyToOne(() => Warehouse, { nullable: false, eager: true }) toWarehouse: Warehouse;
  /** in_transit → received | cancelled */
  @Column({ type: 'varchar', default: 'in_transit' }) status: string;
  @OneToMany(() => StockTransferItem, (i) => i.transfer, { cascade: true }) items: StockTransferItem[];
  @Column({ type: 'text', nullable: true }) note: string | null;
  @ManyToOne(() => User, { nullable: true, eager: true, onDelete: 'SET NULL' }) createdBy: User | null;
  @ManyToOne(() => User, { nullable: true, eager: true, onDelete: 'SET NULL' }) receivedBy: User | null;
  @Column({ type: 'timestamptz', nullable: true }) receivedAt: Date | null;
  @CreateDateColumn() createdAt: Date;
}

@Entity()
export class StockTransferItem {
  @PrimaryGeneratedColumn() id: number;
  @ManyToOne(() => StockTransfer, (t) => t.items, { nullable: false, onDelete: 'CASCADE' }) transfer: StockTransfer;
  @ManyToOne(() => ProductVariant, { nullable: false, eager: true }) variant: ProductVariant;
  @Column(qty) quantity: number;
  @Column(cost) unitCost: number;
}

/** টাকা কোথায় থাকে: Cash, bKash, Nagad, Bank। Balance = entry-গুলোর যোগফল */
@Entity()
export class Account {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() name: string;
  /** cash | mobile | bank | other */
  @Column({ type: 'varchar', default: 'cash' }) type: string;
  /** bKash/ব্যাংক নম্বর */
  @Column({ type: 'varchar', nullable: true }) number: string | null;
  @Column({ default: true }) active: boolean;
  @Column({ default: false }) isDefault: boolean;
  @Column({ type: 'int', default: 0 }) sortOrder: number;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @CreateDateColumn() createdAt: Date;
}

// ───────────────────────── Purchasing ─────────────────────────

@Entity()
export class Purchase {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string;
  @Index() @Column({ type: 'date' }) date: string;
  @ManyToOne(() => Supplier, { nullable: false, eager: true }) supplier: Supplier;
  @ManyToOne(() => Warehouse, { nullable: false, eager: true }) warehouse: Warehouse;
  @OneToMany(() => PurchaseItem, (i) => i.purchase, { cascade: true }) items: PurchaseItem[];
  @Column(money) subtotal: number;
  @Column(money) discount: number;
  /** গাড়িভাড়া, লেবার — পণ্যের দামে ভাগ হয়ে যায় */
  @Column(money) otherCost: number;
  @Column(money) total: number;
  /** received | cancelled */
  @Column({ type: 'varchar', default: 'received' }) status: string;
  @Column({ type: 'varchar', nullable: true }) supplierInvoiceNo: string | null;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'text', nullable: true }) cancelReason: string | null;
  @ManyToOne(() => User, { nullable: true, eager: true, onDelete: 'SET NULL' }) createdBy: User | null;
  @CreateDateColumn() createdAt: Date;
}

@Entity()
export class PurchaseItem {
  @PrimaryGeneratedColumn() id: number;
  @ManyToOne(() => Purchase, (p) => p.items, { nullable: false, onDelete: 'CASCADE' }) purchase: Purchase;
  @ManyToOne(() => ProductVariant, { nullable: false, eager: true }) variant: ProductVariant;
  @Column(qty) quantity: number;
  @Column(money) unitPrice: number;
  @Column(money) lineTotal: number;
  /** discount ও otherCost ভাগ করার পর আসল প্রতি ইউনিট খরচ */
  @Column(cost) landedUnitCost: number;
}

@Entity()
export class SupplierPayment {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string;
  @Index() @Column({ type: 'date' }) date: string;
  @ManyToOne(() => Supplier, { nullable: false, eager: true }) supplier: Supplier;
  @ManyToOne(() => Purchase, { nullable: true, onDelete: 'SET NULL' }) purchase: Purchase | null;
  @Column(money) amount: number;
  /** Phase 2-এর পুরনো ঘর; এখন account ব্যবহার হয় */
  @ManyToOne(() => Lookup, { nullable: true, eager: true, onDelete: 'SET NULL' }) method: Lookup | null;
  /** কোন account থেকে টাকা গেল */
  @ManyToOne(() => Account, { nullable: false, eager: true, onDelete: 'RESTRICT' }) account: Account;
  @Column({ type: 'text', nullable: true }) note: string | null;
  /** মোছা হয় না; বাতিল করলে voidedAt বসে */
  @Column({ type: 'timestamptz', nullable: true }) voidedAt: Date | null;
  @Column({ type: 'text', nullable: true }) voidReason: string | null;
  @ManyToOne(() => User, { nullable: true, eager: true, onDelete: 'SET NULL' }) createdBy: User | null;
  @CreateDateColumn() createdAt: Date;
}

// ───────────────────────── Customers ─────────────────────────

@Entity()
export class Customer {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string;
  @Column() name: string;
  /** 01XXXXXXXXX format-এ রাখা হয়; একই নম্বরে দুজন customer নয় */
  @Index({ unique: true, where: '"phone" IS NOT NULL' }) @Column({ type: 'varchar', nullable: true }) phone: string | null;
  @Column({ type: 'varchar', nullable: true }) district: string | null;
  @Column({ type: 'text', nullable: true }) address: string | null;
  @ManyToOne(() => Lookup, { nullable: true, eager: true, onDelete: 'SET NULL' }) source: Lookup | null;
  @ManyToOne(() => Lookup, { nullable: true, eager: true, onDelete: 'SET NULL' }) customerType: Lookup | null;
  @Column({ default: false }) blacklisted: boolean;
  /** বাকিতে বিক্রির সীমা। null = সীমা নেই */
  @Column({ ...money, nullable: true, default: null }) creditLimit: number | null;
  /** Courier-এর এলাকা (Pathao city/zone/area, RedX area) — শেষ পাঠানো parcel থেকে, পরের বার আগে থেকে বসে */
  @Column({ type: 'jsonb', default: {} }) courierAreas: Record<string, any>;
  @Column({ type: 'text', nullable: true }) notes: string | null;
  @CreateDateColumn() createdAt: Date;
}

// ───────────────────────── টাকা (Account) ─────────────────────────

export const ENTRY_KINDS = ['opening', 'supplier_payment', 'expense', 'customer_payment', 'customer_refund', 'courier_payout', 'transfer', 'adjust'] as const;

/** টাকার আসল হিসাব: প্রতিটা আসা-যাওয়া এক সারি। amount চিহ্নসহ (+ ঢুকল, − বেরোল)। কখনো মোছা হয় না, বাতিলে উল্টো সারি */
@Entity()
@Index(['account', 'date'])
export class AccountEntry {
  @PrimaryGeneratedColumn() id: number;
  @Index() @Column({ type: 'date' }) date: string;
  @ManyToOne(() => Account, { nullable: false, onDelete: 'RESTRICT' }) account: Account;
  @Column({ type: 'varchar' }) kind: string;
  @Column({ ...money, default: undefined }) amount: number;
  @Column({ type: 'varchar', nullable: true }) refType: string | null;
  @Column({ type: 'int', nullable: true }) refId: number | null;
  @Column({ type: 'varchar', nullable: true }) refCode: string | null;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' }) createdBy: User | null;
  @CreateDateColumn() createdAt: Date;
}

/** এক account থেকে আরেকটায় (bKash → Cash)। আয়-খরচ নয় */
@Entity()
@Check(`"fromAccountId" <> "toAccountId"`)
export class AccountTransfer {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string;
  @Index() @Column({ type: 'date' }) date: string;
  @ManyToOne(() => Account, { nullable: false, eager: true }) fromAccount: Account;
  @ManyToOne(() => Account, { nullable: false, eager: true }) toAccount: Account;
  @Column(money) amount: number;
  /** cash out charge ইত্যাদি — খরচ হিসেবে ধরা হয় */
  @Column(money) fee: number;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'timestamptz', nullable: true }) voidedAt: Date | null;
  @Column({ type: 'text', nullable: true }) voidReason: string | null;
  @ManyToOne(() => User, { nullable: true, eager: true, onDelete: 'SET NULL' }) createdBy: User | null;
  @CreateDateColumn() createdAt: Date;
}

@Entity()
export class Expense {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string;
  @Index() @Column({ type: 'date' }) date: string;
  @ManyToOne(() => Lookup, { nullable: false, eager: true, onDelete: 'RESTRICT' }) type: Lookup;
  @ManyToOne(() => Account, { nullable: false, eager: true, onDelete: 'RESTRICT' }) account: Account;
  @Column(money) amount: number;
  /** কাকে দেওয়া হলো */
  @Column({ type: 'varchar', nullable: true }) payee: string | null;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'timestamptz', nullable: true }) voidedAt: Date | null;
  @Column({ type: 'text', nullable: true }) voidReason: string | null;
  @ManyToOne(() => User, { nullable: true, eager: true, onDelete: 'SET NULL' }) createdBy: User | null;
  @CreateDateColumn() createdAt: Date;
}

// ───────────────────────── বিক্রি ─────────────────────────

/** Delivery এলাকা ও charge: ঢাকার ভেতরে, আশেপাশে, বাইরে। ওজন বেশি হলে প্রতি কেজিতে বাড়তি */
@Entity()
export class DeliveryZone {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() name: string;
  @Column(money) charge: number;
  /** এই ওজন পর্যন্ত মূল charge */
  @Column({ type: 'int', default: 1000 }) baseWeightGrams: number;
  /** তার পরে প্রতি কেজিতে (বা তার অংশে) */
  @Column(money) extraPerKg: number;
  @Column({ type: 'int', default: 0 }) sortOrder: number;
  @Column({ default: true }) active: boolean;
  @Column({ default: false }) isDefault: boolean;
}

export const ORDER_CHANNELS = ['online', 'pos', 'wholesale'] as const;
export type OrderChannel = (typeof ORDER_CHANNELS)[number];
/** online: pending → confirmed → packed → shipped → delivered | partial | returned; যেকোনো সময় shipped-এর আগে cancelled
 *  pos/wholesale: completed → (ফেরত হলে) cancelled */
export const ORDER_STATUSES = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'partial', 'returned', 'cancelled', 'completed'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

@Entity()
export class SalesOrder {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string;
  @Index() @Column({ type: 'varchar' }) channel: OrderChannel;
  @Index() @Column({ type: 'varchar' }) status: OrderStatus;
  /** অর্ডার নেওয়ার দিন */
  @Index() @Column({ type: 'date' }) date: string;
  /** বিক্রি কোন দিনে গোনা হবে: online-এ delivered/returned-এর দিন, দোকানে বিক্রির দিন। শেষ না হলে null */
  @Index() @Column({ type: 'date', nullable: true }) saleDate: string | null;

  @ManyToOne(() => Customer, { nullable: true, eager: true, onDelete: 'RESTRICT' }) customer: Customer | null;
  /** অর্ডারের সময়ের নাম-ঠিকানা (পরে customer বদলালেও invoice ঠিক থাকে) */
  @Column({ type: 'varchar', nullable: true }) customerName: string | null;
  @Index() @Column({ type: 'varchar', nullable: true }) customerPhone: string | null;
  @Column({ type: 'text', nullable: true }) address: string | null;
  @Column({ type: 'varchar', nullable: true }) district: string | null;
  @ManyToOne(() => Lookup, { nullable: true, eager: true, onDelete: 'SET NULL' }) source: Lookup | null;
  @ManyToOne(() => Warehouse, { nullable: false, eager: true }) warehouse: Warehouse;
  @ManyToOne(() => DeliveryZone, { nullable: true, eager: true, onDelete: 'SET NULL' }) zone: DeliveryZone | null;

  @OneToMany(() => SalesOrderItem, (i) => i.order, { cascade: true }) items: SalesOrderItem[];
  @Column(money) subtotal: number;
  @Column(money) deliveryCharge: number;
  @Column(money) discount: number;
  /** subtotal + delivery − discount */
  @Column(money) total: number;
  /** শেষ হিসাবে আসলে যত টাকার বিক্রি (partial হলে কম, COD কম এলে কম) */
  @Column({ ...money, nullable: true, default: null }) finalTotal: number | null;

  // ── Courier (online) ──
  @ManyToOne(() => CourierAccount, { nullable: true, eager: true, onDelete: 'RESTRICT' }) courier: CourierAccount | null;
  @Index() @Column({ type: 'varchar', nullable: true }) trackingCode: string | null;
  /** Courier-এর নিজের parcel id (Steadfast consignment_id, Pathao consignment_id, RedX tracking_id) */
  @Index() @Column({ type: 'varchar', nullable: true }) consignmentId: string | null;
  /** Courier-এর দেওয়া শেষ status (যেমন আছে তেমন) ও তার বাংলা/ইংরেজি বার্তা */
  @Column({ type: 'varchar', nullable: true }) courierStatus: string | null;
  @Column({ type: 'text', nullable: true }) courierMessage: string | null;
  @Column({ type: 'timestamptz', nullable: true }) courierStatusAt: Date | null;
  /** Parcel পাঠানোর সময়ের এলাকা/ওজন ইত্যাদি */
  @Column({ type: 'jsonb', nullable: true }) courierMeta: Record<string, any> | null;
  /** নিজে থেকে মেলানো গেল না, মানুষের দেখা দরকার (যেমন আংশিক delivery) */
  @Column({ type: 'text', nullable: true }) courierAlert: string | null;
  /** ship করার সময় courier-কে কত আদায় করতে বলা হলো */
  @Column({ ...money, nullable: true, default: null }) codAmount: number | null;
  /** courier আসলে কত আদায় করল */
  @Column({ ...money, nullable: true, default: null }) codCollected: number | null;
  @Column(money) courierCharge: number;
  @Column(money) codCharge: number;
  @Column(money) returnCharge: number;
  @Column(money) packagingCost: number;
  /** ফেরত মাল গুদামে পৌঁছে গুনে নেওয়া হয়েছে */
  @Column({ type: 'timestamptz', nullable: true }) returnReceivedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true }) confirmedAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) shippedAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) closedAt: Date | null;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'text', nullable: true }) cancelReason: string | null;
  @ManyToOne(() => User, { nullable: true, eager: true, onDelete: 'SET NULL' }) createdBy: User | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity()
export class SalesOrderItem {
  @PrimaryGeneratedColumn() id: number;
  @ManyToOne(() => SalesOrder, (o) => o.items, { nullable: false, onDelete: 'CASCADE' }) order: SalesOrder;
  @ManyToOne(() => ProductVariant, { nullable: false, eager: true, onDelete: 'RESTRICT' }) variant: ProductVariant;
  @Column(qty) quantity: number;
  @Column(money) unitPrice: number;
  @Column(money) lineTotal: number;
  /** মাল বের হওয়ার সময়ের গড় ক্রয় মূল্য (snapshot) */
  @Column({ ...cost, nullable: true, default: null }) unitCost: number | null;
  /** customer নেয়নি / ফেরত এসেছে */
  @Column(qty) returnedQty: number;
  /** ফেরত মালের মধ্যে নষ্ট (stock-এ ফেরেনি) */
  @Column(qty) damagedQty: number;
}

/** অর্ডারের প্রতিটা বদল: কে, কখন, আগে কী ছিল */
@Entity()
export class OrderEvent {
  @PrimaryGeneratedColumn() id: number;
  @Index() @ManyToOne(() => SalesOrder, { nullable: false, onDelete: 'CASCADE' }) order: SalesOrder;
  @Column({ type: 'varchar', nullable: true }) fromStatus: string | null;
  @Column({ type: 'varchar' }) toStatus: string;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @ManyToOne(() => User, { nullable: true, eager: true, onDelete: 'SET NULL' }) user: User | null;
  @CreateDateColumn() createdAt: Date;
}

/** Customer থেকে পাওয়া (বা ফেরত দেওয়া) টাকা: advance, দোকানে payment, বাকি আদায়, refund */
@Entity()
export class CustomerPayment {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string;
  @Index() @Column({ type: 'date' }) date: string;
  @ManyToOne(() => Customer, { nullable: true, eager: true, onDelete: 'RESTRICT' }) customer: Customer | null;
  @ManyToOne(() => SalesOrder, { nullable: true, onDelete: 'RESTRICT' }) order: SalesOrder | null;
  @ManyToOne(() => Account, { nullable: false, eager: true, onDelete: 'RESTRICT' }) account: Account;
  /** receive | refund */
  @Column({ type: 'varchar', default: 'receive' }) kind: string;
  /** সবসময় ধনাত্মক; kind দিয়ে দিক বোঝা যায় */
  @Column(money) amount: number;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'timestamptz', nullable: true }) voidedAt: Date | null;
  @Column({ type: 'text', nullable: true }) voidReason: string | null;
  @ManyToOne(() => User, { nullable: true, eager: true, onDelete: 'SET NULL' }) createdBy: User | null;
  @CreateDateColumn() createdAt: Date;
}

/** Courier একসাথে কয়েকটা অর্ডারের টাকা পাঠায় */
@Entity()
export class CourierPayout {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string;
  @Index() @Column({ type: 'date' }) date: string;
  @ManyToOne(() => CourierAccount, { nullable: false, eager: true, onDelete: 'RESTRICT' }) courier: CourierAccount;
  /** কোন account-এ টাকা ঢুকল */
  @ManyToOne(() => Account, { nullable: false, eager: true, onDelete: 'RESTRICT' }) account: Account;
  @Column(money) amount: number;
  /** courier-এর invoice/payment নম্বর */
  @Column({ type: 'varchar', nullable: true }) reference: string | null;
  @OneToMany(() => CourierPayoutItem, (i) => i.payout, { cascade: true }) items: CourierPayoutItem[];
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'timestamptz', nullable: true }) voidedAt: Date | null;
  @Column({ type: 'text', nullable: true }) voidReason: string | null;
  @ManyToOne(() => User, { nullable: true, eager: true, onDelete: 'SET NULL' }) createdBy: User | null;
  @CreateDateColumn() createdAt: Date;
}

@Entity()
export class CourierPayoutItem {
  @PrimaryGeneratedColumn() id: number;
  @ManyToOne(() => CourierPayout, (p) => p.items, { nullable: false, onDelete: 'CASCADE' }) payout: CourierPayout;
  @Index() @ManyToOne(() => SalesOrder, { nullable: false, eager: true, onDelete: 'RESTRICT' }) order: SalesOrder;
  /** এই অর্ডারের জন্য courier যা দিল (return হলে মাইনাস) */
  @Column({ ...money, default: undefined }) amount: number;
}

/** Courier থেকে আসা প্রতিটা status: webhook, ঘণ্টায় খোঁজ বা হাতে refresh। একই status দুবার এলে dedupeKey আটকায় */
@Entity()
export class CourierEvent {
  @PrimaryGeneratedColumn() id: number;
  @Index() @ManyToOne(() => SalesOrder, { nullable: true, onDelete: 'CASCADE' }) order: SalesOrder | null;
  @ManyToOne(() => CourierAccount, { nullable: false, onDelete: 'CASCADE' }) courier: CourierAccount;
  /** api (parcel তৈরি) | webhook | poll | manual */
  @Column({ type: 'varchar' }) source: string;
  @Column({ type: 'varchar', nullable: true }) consignmentId: string | null;
  @Column({ type: 'varchar', nullable: true }) rawStatus: string | null;
  /** আমাদের ভাষায়: in_transit | delivered | partial | returned | cancelled | hold | pending | unknown */
  @Column({ type: 'varchar', nullable: true }) status: string | null;
  @Column({ type: 'text', nullable: true }) message: string | null;
  @Column({ ...money, nullable: true, default: null }) codAmount: number | null;
  @Column({ ...money, nullable: true, default: null }) charge: number | null;
  /** অর্ডারে কী করা হলো: delivered করা হলো, alert দেওয়া হলো, কিছু না ... */
  @Column({ type: 'varchar', nullable: true }) action: string | null;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ type: 'jsonb', nullable: true }) payload: any;
  @Index({ unique: true }) @Column({ type: 'varchar' }) dedupeKey: string;
  @CreateDateColumn() createdAt: Date;
}

/** পাঠানো প্রতিটা SMS (বা চেষ্টা) */
@Entity()
export class SmsLog {
  @PrimaryGeneratedColumn() id: number;
  @Index() @ManyToOne(() => SalesOrder, { nullable: true, onDelete: 'SET NULL' }) order: SalesOrder | null;
  @Index() @Column({ type: 'varchar' }) phone: string;
  @Column({ type: 'text' }) message: string;
  /** order_confirmed | order_shipped | order_delivered | order_returned | manual | test */
  @Index() @Column({ type: 'varchar' }) event: string;
  /** sent | failed */
  @Index() @Column({ type: 'varchar' }) status: string;
  @Column({ type: 'varchar' }) provider: string;
  @Column({ type: 'int', default: 1 }) parts: number;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ type: 'text', nullable: true }) response: string | null;
  @ManyToOne(() => User, { nullable: true, eager: true, onDelete: 'SET NULL' }) createdBy: User | null;
  @Index() @CreateDateColumn() createdAt: Date;
}

export const ALL_ENTITIES = [
  Role, User, AuditLog, Sequence, Lookup, Setting, CourierAccount, Warehouse, Supplier, Product, ProductVariant,
  StockMovement, StockLevel, StockTransfer, StockTransferItem, Purchase, PurchaseItem, SupplierPayment, Customer,
  Account, AccountEntry, AccountTransfer, Expense, DeliveryZone, SalesOrder, SalesOrderItem, OrderEvent, CustomerPayment, CourierPayout, CourierPayoutItem,
  CourierEvent, SmsLog,
];
