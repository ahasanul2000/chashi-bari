import { Column, CreateDateColumn, Entity, Index, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

const num = { type: 'numeric', precision: 14, scale: 2, default: 0, transformer: { to: (v: any) => v, from: (v: any) => (v === null ? null : Number(v)) } } as const;

@Entity()
export class Role {
  @PrimaryGeneratedColumn() id: number;
  @Column({ unique: true }) name: string;
  @Column('simple-array', { default: '' }) permissions: string[];
  @Column({ default: false }) isSystem: boolean;
}

@Entity()
export class User {
  @PrimaryGeneratedColumn() id: number;
  @Column() name: string;
  @Index({ unique: true }) @Column() username: string;
  @Column({ select: false }) passwordHash: string;
  @ManyToOne(() => Role, { eager: true, nullable: false }) role: Role;
  @Column({ default: true }) active: boolean;
  @CreateDateColumn() createdAt: Date;
}

@Entity()
export class Supplier {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string; // S001
  @Column() name: string;
  @Column({ nullable: true }) company: string;
  @Column({ nullable: true }) phone: string;
  @Column({ nullable: true }) location: string;
  @Column({ nullable: true }) items: string;
  @Column({ nullable: true, type: 'text' }) notes: string;
  @CreateDateColumn() createdAt: Date;
}

@Entity()
export class Customer {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string; // C001
  @Column() name: string;
  @Index() @Column({ nullable: true }) phone: string;
  @Column({ nullable: true }) district: string;
  @Column({ nullable: true, type: 'text' }) address: string;
  @Column({ nullable: true }) source: string; // Facebook, Website, WhatsApp...
  @Column({ nullable: true, type: 'text' }) notes: string;
  @CreateDateColumn() createdAt: Date;
}

@Entity()
export class Product {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() code: string; // P001
  @Column() name: string;
  @Column({ nullable: true }) category: string;
  @Column({ default: 'pcs' }) unit: string;
  @Column(num) buyPrice: number;
  @Column(num) sellPrice: number;
  @Column(num) openingStock: number;
  @Column(num) minStock: number;
  @ManyToOne(() => Supplier, { nullable: true, eager: true, onDelete: 'SET NULL' }) supplier: Supplier;
  @Column({ nullable: true, type: 'text' }) notes: string;
  @Column({ default: true }) active: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

export type StockType = 'purchase' | 'wastage' | 'adjust_plus' | 'adjust_minus' | 'supplier_payment';
export const STOCK_TYPES: StockType[] = ['purchase', 'wastage', 'adjust_plus', 'adjust_minus', 'supplier_payment'];

@Entity()
export class StockMovement {
  @PrimaryGeneratedColumn() id: number;
  @Index() @Column({ type: 'date' }) date: string;
  @Column() type: StockType;
  @ManyToOne(() => Product, { nullable: true, eager: true, onDelete: 'RESTRICT' }) product: Product;
  @Column(num) quantity: number;
  @Column(num) unitCost: number; // purchase/wastage এর জন্য
  @ManyToOne(() => Supplier, { nullable: true, eager: true, onDelete: 'SET NULL' }) supplier: Supplier;
  @Column(num) paid: number; // purchase-এ তখনই কত দিলাম / supplier_payment এ পেমেন্ট
  @Column({ nullable: true, type: 'text' }) note: string;
  @ManyToOne(() => User, { nullable: true, eager: false, onDelete: 'SET NULL' }) createdBy: User;
  @CreateDateColumn() createdAt: Date;
}

@Entity()
export class AuditLog {
  @PrimaryGeneratedColumn() id: number;
  @Index() @Column({ nullable: true }) userId: number;
  @Column({ nullable: true }) userName: string;
  @Column() method: string;
  @Column() path: string;
  @Column({ type: 'jsonb', nullable: true }) body: any;
  @Column({ nullable: true }) statusCode: number;
  @Index() @CreateDateColumn() createdAt: Date;
}

export const ALL_ENTITIES = [Role, User, Supplier, Customer, Product, StockMovement, AuditLog];
