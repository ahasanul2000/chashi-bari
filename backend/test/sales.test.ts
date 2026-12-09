import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { DataSource } from 'typeorm';
import { AuthUser } from '../src/auth/decorators';
import { dbOptions } from '../src/data-source';
import { Account, CourierAccount, Customer, DeliveryZone, Lookup, Product, ProductVariant, User, Warehouse } from '../src/entities';
import { AccountsController, AccountTransfersController, ExpensesController } from '../src/modules/finance/accounts.controller';
import { CodController } from '../src/modules/finance/cod.controller';
import { StockController } from '../src/modules/inventory/stock.controller';
import { StockService } from '../src/modules/inventory/stock.service';
import { ReportsController } from '../src/modules/reports.controller';
import { CustomersController } from '../src/modules/customers.controller';
import { CustomerPaymentsController } from '../src/modules/sales/customer-payments.controller';
import { courierNet, zoneCharge } from '../src/modules/sales/order-math';
import { OrdersController } from '../src/modules/sales/orders.controller';
import { OrdersService } from '../src/modules/sales/orders.service';
import { SmsService } from '../src/modules/sms/sms.service';
import { ALL_PERMISSIONS } from '../src/permissions';

const ds = new DataSource({ ...dbOptions(), database: `${process.env.DB_NAME}_test` } as any);
const stock = new StockService();
const svc = new OrdersService(stock, new SmsService(ds));
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
const owner = (id: number): AuthUser => ({ id, name: 'Test', username: 't', roles: ['Owner'], isOwner: true, permissions: ALL_PERMISSIONS, warehouseIds: null });
const staff = (id: number, perms: string[]): AuthUser => ({ id, name: 'Staff', username: 's', roles: ['X'], isOwner: false, permissions: perms, warehouseIds: null });

let u: AuthUser, w1: Warehouse, ghee: ProductVariant, honey: ProductVariant, cash: Account, bkash: Account, courier: CourierAccount, zone: DeliveryZone, expType: Lookup;
let orders: OrdersController, cod: CodController, accounts: AccountsController, transfers: AccountTransfersController, expenses: ExpensesController;
let reports: ReportsController, custPay: CustomerPaymentsController, customers: CustomersController, stockCtl: StockController;

const lvl = async (variantId: number) => {
  const [r] = await ds.query(`SELECT "onHand"::float AS h, reserved::float AS r FROM stock_level WHERE "variantId" = $1 AND "warehouseId" = $2`, [variantId, w1.id]);
  return { onHand: r?.h ?? 0, reserved: r?.r ?? 0 };
};
const balance = async (accountId: number) => {
  const [r] = await ds.query(`SELECT COALESCE(SUM(amount), 0)::float AS b FROM account_entry WHERE "accountId" = $1`, [accountId]);
  return r.b;
};
const online = (extra: any = {}) => ({
  channel: 'online', date: today, warehouseId: w1.id, zoneId: zone.id, deliveryCharge: 70, discount: 0,
  customer: { name: 'করিম', phone: '01711000001', address: 'মিরপুর ১০, ঢাকা', district: 'ঢাকা' },
  items: [{ variantId: ghee.id, quantity: 2, unitPrice: 750 }], ...extra,
});

before(async () => {
  await ds.initialize();
  await ds.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await ds.runMigrations();
  const user = await ds.getRepository(User).save({ name: 'Test', username: 'test', passwordHash: 'x', roles: [], warehouses: [] });
  u = owner(user.id);
  w1 = await ds.getRepository(Warehouse).save({ code: 'W01', name: 'ঢাকা', isDefault: true });
  cash = await ds.getRepository(Account).findOneByOrFail({ name: 'Cash' });
  bkash = await ds.getRepository(Account).findOneByOrFail({ name: 'bKash' });
  courier = await ds.getRepository(CourierAccount).save({ provider: 'manual', name: 'Steadfast (হাতে)' });
  zone = await ds.getRepository(DeliveryZone).findOneByOrFail({ isDefault: true });
  expType = await ds.getRepository(Lookup).save({ type: 'expense_type', label: 'অফিস ভাড়া' });
  const p = await ds.getRepository(Product).save({ code: 'P001', name: 'ঘি' });
  ghee = await ds.getRepository(ProductVariant).save({ product: p, sku: 'P001-1', name: '৫০০ গ্রাম', sellPrice: 750, wholesalePrice: 680, weightGrams: 550 });
  const p2 = await ds.getRepository(Product).save({ code: 'P002', name: 'মধু' });
  honey = await ds.getRepository(ProductVariant).save({ product: p2, sku: 'P002-1', name: '১ কেজি', sellPrice: 900, weightGrams: 1100 });
  stockCtl = new StockController(ds, stock);
  await stockCtl.adjust({ type: 'opening', warehouseId: w1.id, date: today, lines: [{ variantId: ghee.id, quantity: 20, unitCost: 500 }, { variantId: honey.id, quantity: 10, unitCost: 600 }] }, u);
  orders = new OrdersController(ds, svc);
  cod = new CodController(ds);
  accounts = new AccountsController(ds);
  transfers = new AccountTransfersController(ds);
  expenses = new ExpensesController(ds);
  reports = new ReportsController(ds);
  custPay = new CustomerPaymentsController(ds, svc);
  customers = new CustomersController(ds);
});
after(() => ds.destroy());

describe('হিসাবের ছোট নিয়ম', () => {
  test('এলাকার charge ও ওজনের বাড়তি', () => {
    const z = { charge: 70, baseWeightGrams: 1000, extraPerKg: 20 };
    assert.equal(zoneCharge(z, 900), 70);
    assert.equal(zoneCharge(z, 1001), 90);
    assert.equal(zoneCharge(z, 2650), 110);
  });
  test('courier-এর কাছে পাওনা', () => {
    assert.equal(courierNet({ status: 'delivered', codCollected: 1570, courierCharge: 60, codCharge: 15.7, returnCharge: 0 }), 1494.3);
    assert.equal(courierNet({ status: 'returned', codCollected: 0, courierCharge: 60, codCharge: 0, returnCharge: 30 }), -90);
  });
});

describe('অনলাইন অর্ডার', () => {
  let id: number;

  test('নতুন customer তৈরি হয়; confirm করলে মাল আটকায়, হাতের stock নয়', async () => {
    const r = await orders.create(online({ payments: [{ accountId: bkash.id, amount: 200 }] }), u);
    id = r.id;
    assert.match(r.code, /^CB-\d{4}-0001$/);
    assert.equal(r.total, 1570);
    assert.equal(r.status, 'pending');
    const c = await ds.getRepository(Customer).findOneByOrFail({ phone: '01711000001' });
    assert.equal(c.name, 'করিম');
    assert.deepEqual(await lvl(ghee.id), { onHand: 20, reserved: 0 });
    await orders.confirm(id, u);
    assert.deepEqual(await lvl(ghee.id), { onHand: 20, reserved: 2 });
    assert.equal(await balance(bkash.id), 200);
  });

  test('বিক্রিযোগ্যের বেশি আটকানো যায় না', async () => {
    const r = await orders.create(online({ customer: { name: 'রহিম', phone: '01711000002', address: 'বগুড়া' }, items: [{ variantId: ghee.id, quantity: 19, unitPrice: 750 }] }), u);
    const noForce = staff(u.id, ALL_PERMISSIONS.filter((p) => p !== 'stock.allow_negative'));
    await assert.rejects(() => orders.confirm(r.id, noForce), /বিক্রিযোগ্য আছে 18/);
    await orders.cancel(r.id, { reason: 'test' }, u);
  });

  test('ship-এর আগে বদলালে আটকানো মাল নতুন করে হিসাব', async () => {
    await orders.update(id, { ...online(), items: [{ variantId: ghee.id, quantity: 2, unitPrice: 750 }, { variantId: honey.id, quantity: 1, unitPrice: 900 }], discount: 20 }, u);
    assert.deepEqual(await lvl(ghee.id), { onHand: 20, reserved: 2 });
    assert.deepEqual(await lvl(honey.id), { onHand: 10, reserved: 1 });
    const o = await orders.get(id, u);
    assert.equal(o.total, 1500 + 900 + 70 - 20);
    assert.ok(o.events.some((e: any) => /Discount 0 → 20/.test(e.note ?? '')));
  });

  test('ship: হাতের stock কমে, আটকানো ছাড়ে, COD = মোট − advance, ক্রয় মূল্য snapshot', async () => {
    await orders.ship(id, { courierId: courier.id, trackingCode: 'SF123', courierCharge: 60 }, u);
    assert.deepEqual(await lvl(ghee.id), { onHand: 18, reserved: 0 });
    assert.deepEqual(await lvl(honey.id), { onHand: 9, reserved: 0 });
    const o = await orders.get(id, u);
    assert.equal(o.codAmount, 2450 - 200);
    assert.equal(o.items[0].unitCost, 500);
    await assert.rejects(() => orders.update(id, online(), u), /Shipped/);
    await assert.rejects(() => orders.cancel(id, { reason: 'x' }, u), /Shipped/);
  });

  test('delivered: বিক্রি গোনা হয়, courier-এর কাছে পাওনা', async () => {
    await orders.deliver(id, { date: today, codCharge: 22.5 }, u);
    const o = await orders.get(id, u);
    assert.equal(o.status, 'delivered');
    assert.equal(o.finalTotal, 2450);
    assert.equal(o.courierNet, 2250 - 60 - 22.5);
    // লাভ = 2450 − (2×500 + 600) − 60 − 22.5
    assert.equal(o.profit, 2450 - 1600 - 82.5);
    const s = await cod.summary();
    assert.equal(s.total, 2167.5);
  });

  test('আংশিক delivery: নেওয়া পণ্যের দামে COD; ফেরত মাল গুনে ভালোটা stock-এ', async () => {
    const r = await orders.create(online({ customer: { name: 'সালমা', phone: '01811000003', address: 'রাজশাহী' }, items: [{ variantId: ghee.id, quantity: 3, unitPrice: 750 }], confirm: true }), u);
    await orders.ship(r.id, { courierId: courier.id, courierCharge: 120 }, u);
    assert.equal((await lvl(ghee.id)).onHand, 15);
    const o0 = await orders.get(r.id, u);
    await orders.deliver(r.id, { date: today, returns: [{ itemId: o0.items[0].id, quantity: 1 }], returnCharge: 30 }, u);
    const o = await orders.get(r.id, u);
    assert.equal(o.status, 'partial');
    assert.equal(o.codCollected, 1500 + 70);
    assert.equal(o.courierNet, 1570 - 120 - 30);
    await assert.rejects(() => orders.receiveReturn(r.id, { lines: [{ itemId: o.items[0].id, good: 1, damaged: 1 }] }, u), /ভালো \+ নষ্ট/);
    await orders.receiveReturn(r.id, { lines: [{ itemId: o.items[0].id, good: 1, damaged: 0 }] }, u);
    assert.equal((await lvl(ghee.id)).onHand, 16);
    await assert.rejects(() => orders.receiveReturn(r.id, { lines: [] }, u), /আগেই/);
  });

  test('পুরো return: advance রেখে দেওয়া আয়; courier charge ক্ষতি; নষ্ট মাল stock-এ ফেরে না', async () => {
    const r = await orders.create(online({ customer: { name: 'ঝুঁকি', phone: '01911000004', address: 'খুলনা' }, items: [{ variantId: honey.id, quantity: 2, unitPrice: 900 }], confirm: true, payments: [{ accountId: bkash.id, amount: 150 }] }), u);
    await orders.ship(r.id, { courierId: courier.id, courierCharge: 120 }, u);
    await orders.markReturned(r.id, { date: today, returnCharge: 60 }, u);
    const o = await orders.get(r.id, u);
    assert.equal(o.finalTotal, 150);
    assert.equal(o.courierNet, -180);
    await orders.receiveReturn(r.id, { lines: [{ itemId: o.items[0].id, good: 1, damaged: 1 }] }, u);
    assert.equal((await lvl(honey.id)).onHand, 8); // 9 − 2 + 1
    const o2 = await orders.get(r.id, u);
    assert.equal(o2.damagedCost, 600);
    assert.equal(o2.profit, 150 - 0 - 120 - 60 - 600);
  });

  test('advance নেওয়া অর্ডার বাতিল করতে পুরো টাকা ফেরত দিতে হয়', async () => {
    const r = await orders.create(online({ customer: { name: 'বাতিল', phone: '01611000005', address: 'সিলেট' }, payments: [{ accountId: cash.id, amount: 100 }], confirm: true }), u);
    const before = await balance(cash.id);
    await assert.rejects(() => orders.cancel(r.id, { reason: 'customer চায় না' }, u), /advance/);
    await orders.cancel(r.id, { reason: 'customer চায় না', refund: { accountId: cash.id, amount: 100 } }, u);
    assert.equal(await balance(cash.id), before - 100);
    assert.equal((await lvl(ghee.id)).reserved, 0);
  });

  test('একসাথে অনেক: confirm, ship — ভুলটা আলাদা দেখায়, বাকিগুলো হয়', async () => {
    const a = await orders.create(online({ customer: { name: 'A', phone: '01511000006', address: 'ঢাকা' } }), u);
    const b = await orders.create(online({ customer: { name: 'B', phone: '01511000007', address: 'ঢাকা' }, items: [{ variantId: honey.id, quantity: 50, unitPrice: 900 }] }), u);
    const noForce = staff(u.id, ALL_PERMISSIONS.filter((p) => p !== 'stock.allow_negative'));
    const r = await orders.bulk({ ids: [a.id, b.id], action: 'confirm' }, noForce);
    assert.equal(r.done, 1);
    assert.equal(r.failed, 1);
    assert.match(r.results[1].error!, /বিক্রিযোগ্য/);
    const s = await orders.bulk({ ids: [a.id], action: 'ship', courierId: courier.id }, u);
    assert.equal(s.done, 1);
    await orders.cancel(b.id, { reason: 'stock নেই' }, u);
  });

  test('customer-এর হিসাব: ২টা return হলে ঝুঁকিপূর্ণ', async () => {
    const c = await customers.byPhone('01911000004', u) as any;
    assert.equal(c.stats.returned, 1);
    assert.equal(c.stats.risky, false);
  });
});

describe('COD payout', () => {
  test('courier টাকা পাঠালে account-এ ঢোকে, অর্ডারগুলো মেলানো হয়', async () => {
    const list = await cod.unsettled(String(courier.id));
    assert.equal(list.length, 3); // delivered, partial, returned
    const sum = list.reduce((s: number, r: any) => s + r.net, 0);
    const before = await balance(bkash.id);
    const p = await cod.create({ date: today, courierId: courier.id, accountId: bkash.id, reference: 'INV-77', items: list.map((r: any) => ({ orderId: r.id, amount: r.net })) }, u);
    assert.equal(p.amount, Math.round(sum * 100) / 100);
    assert.equal(await balance(bkash.id), Math.round((before + sum) * 100) / 100);
    assert.equal((await cod.unsettled(String(courier.id))).length, 0);
    await assert.rejects(() => cod.create({ date: today, courierId: courier.id, accountId: bkash.id, items: [{ orderId: list[0].id, amount: 1 }] }, u), /আগেই মেলানো/);
    // বাতিল করলে আবার অমীমাংসিত
    await cod.void(p.id, { reason: 'ভুল' }, u);
    assert.equal(await balance(bkash.id), before);
    assert.equal((await cod.unsettled(String(courier.id))).length, 3);
    await cod.create({ date: today, courierId: courier.id, accountId: bkash.id, items: list.map((r: any) => ({ orderId: r.id, amount: r.net })) }, u);
  });
});

describe('দোকান ও wholesale', () => {
  test('POS: cash + bKash মিলিয়ে, সাথে সাথে stock কমে ও বিক্রি গোনা', async () => {
    const c0 = await balance(cash.id), b0 = await balance(bkash.id);
    const h0 = (await lvl(ghee.id)).onHand;
    const r = await orders.create({ channel: 'pos', date: today, warehouseId: w1.id, items: [{ variantId: ghee.id, quantity: 1, unitPrice: 750 }], payments: [{ accountId: cash.id, amount: 500 }, { accountId: bkash.id, amount: 250 }] }, u);
    assert.match(r.code, /^PS-/);
    assert.equal(r.status, 'completed');
    assert.equal(r.due, 0);
    assert.equal((await lvl(ghee.id)).onHand, h0 - 1);
    assert.equal(await balance(cash.id), c0 + 500);
    assert.equal(await balance(bkash.id), b0 + 250);
  });

  test('walk-in customer বাকিতে নিতে পারে না', async () => {
    await assert.rejects(() => orders.create({ channel: 'pos', date: today, warehouseId: w1.id, items: [{ variantId: ghee.id, quantity: 1, unitPrice: 750 }], payments: [{ accountId: cash.id, amount: 700 }] }, u), /customer বাছুন/);
  });

  test('দাম কমানোর অনুমতি না থাকলে wholesale দামের নিচে নয়', async () => {
    const cashier = staff(u.id, ['pos.sell']);
    await assert.rejects(() => orders.create({ channel: 'pos', date: today, warehouseId: w1.id, items: [{ variantId: ghee.id, quantity: 1, unitPrice: 600 }], payments: [{ accountId: cash.id, amount: 600 }] }, cashier), /দাম কমানোর/);
  });

  let shop: number;
  test('Wholesale বাকিতে: সীমা পার হলে আটকায়; পরে আদায় পুরনো invoice থেকে শোধ', async () => {
    const c = await ds.getRepository(Customer).save({ code: 'C9001', name: 'রহমান স্টোর', phone: '01722000001', creditLimit: 5000 });
    shop = c.id;
    const a = await orders.create({ channel: 'wholesale', date: today, warehouseId: w1.id, customerId: c.id, items: [{ variantId: ghee.id, quantity: 5, unitPrice: 680 }], payments: [{ accountId: cash.id, amount: 1000 }] }, u);
    assert.equal(a.due, 2400);
    const mgr = staff(u.id, ['wholesale.sell', 'sales.discount']);
    await assert.rejects(() => orders.create({ channel: 'wholesale', date: today, warehouseId: w1.id, customerId: c.id, items: [{ variantId: ghee.id, quantity: 4, unitPrice: 680 }] }, mgr), /সীমা/);
    const b = await orders.create({ channel: 'wholesale', date: today, warehouseId: w1.id, customerId: c.id, items: [{ variantId: honey.id, quantity: 2, unitPrice: 850 }] }, u);
    assert.equal(b.due, 1700);
    await custPay.create({ customerId: c.id, date: today, accountId: cash.id, amount: 3000 }, u);
    const l = await customers.ledger(c.id);
    assert.equal(l.due, 1100);
    assert.equal(l.open.length, 1);
    assert.equal(l.open[0].code, b.code);
    assert.equal(l.open[0].due, 1100);
    const rec = await reports.receivables();
    assert.equal(rec.rows.find((r: any) => r.id === c.id).due, 1100);
  });

  test('দোকানের বিক্রি বাতিল = পুরো ফেরত: মাল stock-এ, টাকা জমা থাকে', async () => {
    const before = (await lvl(honey.id)).onHand;
    const { rows } = await orders.list({ channel: 'wholesale', customerId: String(shop) } as any, u);
    const honeySale = rows.find((r: any) => r.total === 1700)!;
    await orders.cancel(honeySale.id, { reason: 'মাল ফেরত দিল' }, u);
    assert.equal((await lvl(honey.id)).onHand, before + 2);
    const l = await customers.ledger(shop);
    assert.equal(l.due, -600); // ৩০০০ আদায় − ২৪০০ বাকি → ৬০০ জমা
    await custPay.create({ customerId: shop, date: today, accountId: cash.id, amount: 600, kind: 'refund' }, u);
    assert.equal((await customers.ledger(shop)).due, 0);
    await assert.rejects(() => custPay.create({ customerId: shop, date: today, accountId: cash.id, amount: 1, kind: 'refund' }, u), /জমা 0/);
  });
});

describe('খরচ ও account', () => {
  test('খরচ account থেকে বাদ; বাতিলে ফেরে', async () => {
    const b0 = await balance(cash.id);
    const x = await expenses.create({ date: today, typeId: expType.id, accountId: cash.id, amount: 5000, payee: 'বাড়িওয়ালা' }, u);
    assert.equal(await balance(cash.id), b0 - 5000);
    const l = await expenses.list({ from: today, to: today } as any);
    assert.equal(l.sum, 5000);
    await expenses.void(x.id, { reason: 'দুবার' }, u);
    assert.equal(await balance(cash.id), b0);
    await expenses.create({ date: today, typeId: expType.id, accountId: cash.id, amount: 3000 }, u);
  });

  test('transfer আয়-খরচ নয়; charge খরচ', async () => {
    const c0 = await balance(cash.id), b0 = await balance(bkash.id);
    await transfers.create({ date: today, fromAccountId: bkash.id, toAccountId: cash.id, amount: 1000, fee: 18.5 }, u);
    assert.equal(await balance(bkash.id), Math.round((b0 - 1018.5) * 100) / 100);
    assert.equal(await balance(cash.id), c0 + 1000);
    const led = await accounts.ledger(bkash.id, {} as any);
    assert.equal(led.balance, await balance(bkash.id));
    assert.equal(led.rows[0].balance, led.balance);
  });

  test('গুনে মেলানো (adjust) ও নতুন account শুরুর balance সহ', async () => {
    const a = await accounts.create({ name: 'DBBL', type: 'bank', openingBalance: 25000 }, u);
    assert.equal(await balance(a.id), 25000);
    await accounts.adjust(a.id, { date: today, amount: -50, note: 'ব্যাংক charge' }, u);
    assert.equal(await balance(a.id), 24950);
  });
});

describe('লাভ-ক্ষতি', () => {
  test('report-এর সংখ্যা অর্ডারগুলোর সাথে মেলে', async () => {
    const r = await reports.profit({ from: today, to: today, group: 'day' });
    const t = r.total as any;
    // বিক্রি: online delivered 2450 + partial 1570 + POS 750 + wholesale 3400 (বাতিলটা বাদ)
    assert.equal(t.sales, 2450 + 1570 + 750 + 3400);
    assert.equal(t.keptAdvance, 150);
    // ক্রয় মূল্য: 1600 + 2×500 + 500 + 5×500 (return-এর মাল বাদ)
    assert.equal(t.cogs, 1600 + 1000 + 500 + 2500);
    assert.equal(t.courierCost, 60 + 22.5 + 120); // delivered + partial
    assert.equal(t.returnLoss, 30 + (120 + 60 + 600)); // partial return charge + পুরো return
    assert.equal(t.expenses, 3000 + 18.5);
    assert.equal(t.netProfit, t.revenue - t.cogs - t.courierCost - t.packaging - t.returnLoss - t.expenses - t.stockLoss);
    const pr = await reports.products({ from: today, to: today }, u);
    const g = pr.rows.find((x: any) => x.sku === 'P001-1');
    assert.equal(g.qty, 2 + 2 + 1 + 5);
  });
});
