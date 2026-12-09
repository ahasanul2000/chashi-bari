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

export const MOVEMENT_TYPES = ['opening', 'purchase', 'purchase_cancel', 'wastage', 'adjust', 'transfer_out', 'transfer_in'] as const;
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
  @ManyToOne(() => Lookup, { nullable: true, eager: true, onDelete: 'SET NULL' }) method: Lookup | null;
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
  @Column({ type: 'text', nullable: true }) notes: string | null;
  @CreateDateColumn() createdAt: Date;
}

export const ALL_ENTITIES = [
  Role, User, AuditLog, Sequence, Lookup, Setting, CourierAccount, Warehouse, Supplier, Product, ProductVariant,
  StockMovement, StockLevel, StockTransfer, StockTransferItem, Purchase, PurchaseItem, SupplierPayment, Customer,
];
