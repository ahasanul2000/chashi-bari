import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { DataSource } from 'typeorm';
import { AuthUser } from '../src/auth/decorators';
import { dbOptions } from '../src/data-source';
import { Lookup, Product, ProductVariant, Supplier, User, Warehouse } from '../src/entities';
import { StockController } from '../src/modules/inventory/stock.controller';
import { StockService } from '../src/modules/inventory/stock.service';
import { TransfersController } from '../src/modules/inventory/transfers.controller';
import { landedCosts, PurchasesController } from '../src/modules/purchasing/purchases.controller';
import { SupplierPaymentsController, SuppliersController } from '../src/modules/purchasing/suppliers.controller';
import { ALL_PERMISSIONS } from '../src/permissions';

// আলাদা test database: <DB_NAME>_test — প্রতিবার খালি করে migration চালানো হয়
const ds = new DataSource({ ...dbOptions(), database: `${process.env.DB_NAME}_test` } as any);
const stock = new StockService();
const owner = (id: number): AuthUser => ({ id, name: 'Test', username: 't', roles: ['Owner'], isOwner: true, permissions: ALL_PERMISSIONS, warehouseIds: null });
const staff = (id: number, perms: string[], wh: number[] | null = null): AuthUser => ({ id, name: 'Staff', username: 's', roles: ['X'], isOwner: false, permissions: perms, warehouseIds: wh });
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });

let u: AuthUser, w1: Warehouse, w2: Warehouse, sup: Supplier, ghee: ProductVariant, oil: ProductVariant, cash: Lookup;
let purchases: PurchasesController, transfers: TransfersController, stockCtl: StockController, suppliers: SuppliersController, payments: SupplierPaymentsController;

const level = async (variantId: number, warehouseId: number) => {
  const [r] = await ds.query(`SELECT "onHand"::float AS q FROM stock_level WHERE "variantId" = $1 AND "warehouseId" = $2`, [variantId, warehouseId]);
  return r?.q ?? 0;
};
const avg = async (variantId: number) => (await ds.getRepository(ProductVariant).findOneByOrFail({ id: variantId })).avgCost;

before(async () => {
  await ds.initialize();
  await ds.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await ds.runMigrations();
  const user = await ds.getRepository(User).save({ name: 'Test', username: 'test', passwordHash: 'x', roles: [], warehouses: [] });
  u = owner(user.id);
  w1 = await ds.getRepository(Warehouse).save({ code: 'W01', name: 'ঢাকা', isDefault: true });
  w2 = await ds.getRepository(Warehouse).save({ code: 'W02', name: 'বগুড়া' });
  sup = await ds.getRepository(Supplier).save({ code: 'S001', name: 'রহিম ঘি' });
  cash = await ds.getRepository(Lookup).save({ type: 'payment_method', label: 'Cash' });
  const p = await ds.getRepository(Product).save({ code: 'P001', name: 'ঘি' });
  ghee = await ds.getRepository(ProductVariant).save({ product: p, sku: 'P001-1', name: '৫০০ গ্রাম', sellPrice: 750 });
  const p2 = await ds.getRepository(Product).save({ code: 'P002', name: 'সরিষার তেল' });
  oil = await ds.getRepository(ProductVariant).save({ product: p2, sku: 'P002-1', name: '১ লিটার', sellPrice: 320 });
  purchases = new PurchasesController(ds, stock);
  transfers = new TransfersController(ds, stock);
  stockCtl = new StockController(ds, stock);
  suppliers = new SuppliersController(ds);
  payments = new SupplierPaymentsController(ds);
});
after(() => ds.destroy());

describe('landed cost', () => {
  test('discount ও গাড়িভাড়া দাম অনুযায়ী ভাগ হয়', () => {
    const r = landedCosts([{ quantity: 10, unitPrice: 500 }, { quantity: 10, unitPrice: 250 }], 150, 300);
    assert.equal(r.subtotal, 7500);
    assert.equal(r.total, 7650);
    // ৫০০০/৭৫০০ ভাগ = ২/৩ × (৩০০−১৫০) = ১০০ → (৫০০০+১০০)/১০ = ৫১০
    assert.equal(r.lines[0].landedUnitCost, 510);
    assert.equal(r.lines[1].landedUnitCost, 255);
  });
});

describe('stock ও গড় ক্রয় মূল্য', () => {
  test('শুরুর stock দামসহ গড় বসায়', async () => {
    await stockCtl.adjust({ type: 'opening', warehouseId: w1.id, date: today, lines: [{ variantId: ghee.id, quantity: 10, unitCost: 600 }] }, u);
    assert.equal(await level(ghee.id, w1.id), 10);
    assert.equal(await avg(ghee.id), 600);
  });

  test('নতুন দামে কেনা হলে weighted average', async () => {
    const r = await purchases.create({ supplierId: sup.id, warehouseId: w1.id, date: today, items: [{ variantId: ghee.id, quantity: 10, unitPrice: 700 }], payment: { amount: 3000, methodId: cash.id } }, u);
    assert.match(r.code, /^PU-\d{4}-0001$/);
    assert.equal(await level(ghee.id, w1.id), 20);
    assert.equal(await avg(ghee.id), 650); // (10×600 + 10×700) / 20
  });

  test('নষ্ট হলে stock কমে, গড় বদলায় না', async () => {
    await stockCtl.adjust({ type: 'wastage', warehouseId: w1.id, date: today, lines: [{ variantId: ghee.id, quantity: 2 }], note: 'বোতল ভাঙা' }, u);
    assert.equal(await level(ghee.id, w1.id), 18);
    assert.equal(await avg(ghee.id), 650);
    const [m] = await ds.query(`SELECT "unitCost"::float AS c, quantity::float AS q FROM stock_movement WHERE type = 'wastage'`);
    assert.deepEqual(m, { c: 650, q: -2 });
  });

  test('stock-এর বেশি বের করা যায় না (অনুমতি ছাড়া)', async () => {
    const s = staff(u.id, ['stock.adjust']);
    await assert.rejects(() => stockCtl.adjust({ type: 'wastage', warehouseId: w1.id, date: today, lines: [{ variantId: ghee.id, quantity: 19 }] }, s), /আছে 18/);
    assert.equal(await level(ghee.id, w1.id), 18);
  });

  test('ভবিষ্যতের তারিখ নেওয়া হয় না', async () => {
    await assert.rejects(() => stockCtl.adjust({ type: 'wastage', warehouseId: w1.id, date: '2099-01-01', lines: [{ variantId: ghee.id, quantity: 1 }] }, u), /ভবিষ্যতের/);
  });

  test('অন্য গুদামের অনুমতি না থাকলে আটকায়', async () => {
    const s = staff(u.id, ['stock.adjust'], [w2.id]);
    await assert.rejects(() => stockCtl.adjust({ type: 'wastage', warehouseId: w1.id, date: today, lines: [{ variantId: ghee.id, quantity: 1 }] }, s), /অনুমতি নেই/);
  });

  test('একসাথে দুটো বের করা: শেষ পিসটা একজনই পায়', async () => {
    await stockCtl.adjust({ type: 'opening', warehouseId: w2.id, date: today, lines: [{ variantId: oil.id, quantity: 1, unitCost: 250 }] }, u);
    const s = staff(u.id, ['stock.adjust']);
    const tries = await Promise.allSettled([1, 2, 3].map(() => stockCtl.adjust({ type: 'wastage', warehouseId: w2.id, date: today, lines: [{ variantId: oil.id, quantity: 1 }] }, s)));
    assert.equal(tries.filter((t) => t.status === 'fulfilled').length, 1);
    assert.equal(await level(oil.id, w2.id), 0);
  });
});

describe('transfer', () => {
  test('পাঠালে উৎসে কমে, গ্রহণে গন্তব্যে বাড়ে, গড় একই থাকে', async () => {
    const t = await transfers.create({ fromWarehouseId: w1.id, toWarehouseId: w2.id, date: today, items: [{ variantId: ghee.id, quantity: 5 }] }, u);
    assert.equal(await level(ghee.id, w1.id), 13);
    assert.equal(await level(ghee.id, w2.id), 0);
    // পথে থাকা অবস্থায় কেনা: পথের ৫টাও গড়ে ধরা হয় → (18×650 + 2×800)/20 = 665
    await purchases.create({ supplierId: sup.id, warehouseId: w1.id, date: today, items: [{ variantId: ghee.id, quantity: 2, unitPrice: 800 }] }, u);
    assert.equal(await avg(ghee.id), 665);
    await transfers.receive(t.id, { date: today }, u);
    assert.equal(await level(ghee.id, w2.id), 5);
    assert.equal(await avg(ghee.id), 665);
    await assert.rejects(() => transfers.receive(t.id, { date: today }, u), /আগেই/);
  });

  test('পথে থাকতে বাতিল করলে উৎসে ফেরত', async () => {
    const t = await transfers.create({ fromWarehouseId: w1.id, toWarehouseId: w2.id, date: today, items: [{ variantId: ghee.id, quantity: 3 }] }, u);
    assert.equal(await level(ghee.id, w1.id), 12);
    await transfers.cancel(t.id, { reason: 'ভুল গুদাম' }, u);
    assert.equal(await level(ghee.id, w1.id), 15);
  });
});

describe('purchase বাতিল ও supplier বাকি', () => {
  test('বাকি = কেনা − payment; বাতিলে কেনা বাদ, payment অগ্রিম থাকে', async () => {
    let s = await suppliers.get(sup.id, u) as any;
    // কেনা: 7000 + 1600 = 8600, payment 3000
    assert.equal(s.due, 5600);
    const p = await purchases.create({ supplierId: sup.id, warehouseId: w1.id, date: today, items: [{ variantId: oil.id, quantity: 4, unitPrice: 300 }], payment: { amount: 1200 } }, u);
    s = await suppliers.get(sup.id, u);
    assert.equal(s.due, 5600);
    await purchases.cancel(p.id, { reason: 'ভুল এন্ট্রি' }, u);
    assert.equal(await level(oil.id, w1.id), 0);
    s = await suppliers.get(sup.id, u);
    assert.equal(s.due, 4400); // 1200 অগ্রিম হিসেবে থেকে গেল
    await assert.rejects(() => purchases.cancel(p.id, { reason: 'আবার' }, u), /আগেই বাতিল/);
  });

  test('payment বাতিল করলে বাকি ফিরে আসে; ledger-এর শেষ বাকি মেলে', async () => {
    const pay = await payments.create({ supplierId: sup.id, date: today, amount: 400, methodId: cash.id }, u);
    assert.equal(((await suppliers.get(sup.id, u)) as any).due, 4000);
    await payments.void(pay.id, { reason: 'ভুল অঙ্ক' });
    assert.equal(((await suppliers.get(sup.id, u)) as any).due, 4400);
    const l = await suppliers.ledger(sup.id);
    assert.equal(l.due, 4400);
  });

  test('মাল বিক্রি/সরানো হয়ে গেলে কেনা বাতিল আটকায়', async () => {
    const p = await purchases.create({ supplierId: sup.id, warehouseId: w2.id, date: today, items: [{ variantId: oil.id, quantity: 2, unitPrice: 300 }] }, u);
    await stockCtl.adjust({ type: 'wastage', warehouseId: w2.id, date: today, lines: [{ variantId: oil.id, quantity: 2 }] }, u);
    await assert.rejects(() => purchases.cancel(p.id, { reason: 'x' }, staff(u.id, ['purchases.cancel'])), /আছে 0/);
  });
});
