import 'reflect-metadata';
/**
 * Client-কে দেখানোর জন্য পরিষ্কার নমুনা তথ্য (খালি database-এ, `npm run seed`-এর পরে):
 *   npm run demo-seed
 * গত ~৪ সপ্তাহের কেনা, অনলাইন অর্ডার (সব অবস্থায়), দোকানে ও wholesale বিক্রি, খরচ, courier payout, SMS।
 * Courier "demo mode"-এ (COURIER_DEMO=1) আসল courier-এ কিছু যায় না; SMS "পরীক্ষা" mode-এ।
 * আগে থেকে পণ্য থাকলে থামে (ভুল করে আসল database-এ না চলে)।
 */
process.env.NODE_ENV = 'test'; // পেছনের timer বন্ধ: script শেষ হলে বেরিয়ে যায়
process.env.COURIER_DEMO = '1';
import { NestFactory } from '@nestjs/core';
import * as bcrypt from 'bcryptjs';
import { DataSource, EntityManager } from 'typeorm';
import { AppModule } from '../src/app.module';
import { AuthUser } from '../src/auth/decorators';
import { Account, Lookup, Role, Setting, User, Warehouse } from '../src/entities';
import { AccountsController, ExpensesController } from '../src/modules/finance/accounts.controller';
import { CodController } from '../src/modules/finance/cod.controller';
import { ProductsController } from '../src/modules/catalog/products.controller';
import { StockService } from '../src/modules/inventory/stock.service';
import { PurchasesController } from '../src/modules/purchasing/purchases.controller';
import { SupplierPaymentsController, SuppliersController } from '../src/modules/purchasing/suppliers.controller';
import { CourierService } from '../src/modules/courier/courier.service';
import { OrdersService } from '../src/modules/sales/orders.service';
import { SettingsController } from '../src/modules/settings/settings.controller';
import { SmsService } from '../src/modules/sms/sms.service';
import { ALL_PERMISSIONS } from '../src/permissions';

// নির্দিষ্ট seed-এর random: প্রতিবার একই রকম তথ্য
let seed = 20261212;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const dayAgo = (n: number) => { const d = new Date(Date.now() + 6 * 3600_000 - n * 86400_000); return d.toISOString().slice(0, 10); };

const PRODUCTS = [
  { name: 'গাওয়া ঘি', cat: 'ঘি', unit: 'jar', cost: [380, 740], v: [['২৫০ গ্রাম', 450, 250, 410], ['৫০০ গ্রাম', 850, 500, 780]] },
  { name: 'খাঁটি সরিষার তেল (ঘানি ভাঙা)', cat: 'তেল', unit: 'litre', cost: [250, 1180], v: [['১ লিটার', 320, 950, 290], ['৫ লিটার', 1500, 4700, 1400]] },
  { name: 'সুন্দরবনের খলিশা মধু', cat: 'মধু', unit: 'jar', cost: [430, 820], v: [['৫০০ গ্রাম', 550, 550, 500], ['১ কেজি', 1050, 1100, 960]] },
  { name: 'কালিজিরা ফুলের মধু', cat: 'মধু', unit: 'jar', cost: [520], v: [['৫০০ গ্রাম', 650, 550, 600]] },
  { name: 'চিনিগুঁড়া চাল', cat: 'চাল', unit: 'kg', cost: [125, 600], v: [['১ কেজি', 160, 1000, 145], ['৫ কেজি', 780, 5000, 720]] },
  { name: 'লাল আটা (ঢেঁকি ছাটা)', cat: 'আটা', unit: 'kg', cost: [70], v: [['১ কেজি', 95, 1000, 85]] },
  { name: 'দেশি মসুর ডাল', cat: 'ডাল', unit: 'kg', cost: [118], v: [['১ কেজি', 150, 1000, 138]] },
  { name: 'হলুদ গুঁড়া', cat: 'মশলা', unit: 'packet', cost: [95], v: [['২০০ গ্রাম', 140, 200, 125]] },
  { name: 'মরিয়ম খেজুর', cat: 'খেজুর', unit: 'box', cost: [620], v: [['৫০০ গ্রাম', 850, 500, 790]] },
  { name: 'কাঠবাদাম', cat: 'বাদাম', unit: 'packet', cost: [520], v: [['৫০০ গ্রাম', 690, 500, 640]] },
] as const;

const FIRST = ['রহিম', 'করিম', 'সাদিয়া', 'নুসরাত', 'তানভীর', 'মাহমুদা', 'আরিফ', 'ফারহানা', 'সাকিব', 'জান্নাতুল', 'রাশেদ', 'শারমিন', 'ইমরান', 'তাসলিমা', 'হাসান', 'রুমানা', 'মেহেদী', 'আফসানা', 'নাঈম', 'সুমাইয়া'];
const LAST = ['আহমেদ', 'হোসেন', 'ইসলাম', 'রহমান', 'চৌধুরী', 'খান', 'সরকার', 'মিয়া', 'আক্তার', 'হক'];
const PLACES = [
  ['মিরপুর ১০, ঢাকা', 'ঢাকা'], ['উত্তরা সেক্টর ৭, ঢাকা', 'ঢাকা'], ['ধানমন্ডি ১৫, ঢাকা', 'ঢাকা'], ['মোহাম্মদপুর, ঢাকা', 'ঢাকা'], ['বসুন্ধরা আ/এ, ঢাকা', 'ঢাকা'],
  ['বাড্ডা, ঢাকা', 'ঢাকা'], ['সাভার, ঢাকা', 'ঢাকা'], ['নারায়ণগঞ্জ সদর', 'নারায়ণগঞ্জ'], ['গাজীপুর চৌরাস্তা', 'গাজীপুর'], ['আগ্রাবাদ, চট্টগ্রাম', 'চট্টগ্রাম'],
  ['জিন্দাবাজার, সিলেট', 'সিলেট'], ['সাতমাথা, বগুড়া', 'বগুড়া'], ['সোনাডাঙ্গা, খুলনা', 'খুলনা'], ['সাহেব বাজার, রাজশাহী', 'রাজশাহী'], ['কান্দিরপাড়, কুমিল্লা', 'কুমিল্লা'],
];

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const ds = app.get(DataSource);
  const [{ n: hasProducts }] = await ds.query(`SELECT COUNT(*)::int AS n FROM product`);
  if (hasProducts > 0 && !process.argv.includes('--force')) throw new Error('Database-এ আগে থেকেই পণ্য আছে — demo তথ্য শুধু খালি database-এ। (জোর করে: -- --force)');

  // ── Demo login: client-এর জন্য আলাদা user (Owner role) ──
  const owner = await ds.getRepository(Role).findOneByOrFail({ isOwner: true });
  const ownerUser = await ds.getRepository(User).createQueryBuilder('u').innerJoin('u.roles', 'r').where('r.isOwner').orderBy('u.id').getOneOrFail();
  const demoPass = process.env.DEMO_PASS || 'demo1234';
  let demo = await ds.getRepository(User).findOne({ where: { username: 'demo' } });
  if (!demo) demo = await ds.getRepository(User).save({ name: 'Demo (Chashi Bari)', username: 'demo', roles: [owner], warehouses: [], passwordHash: await bcrypt.hash(demoPass, 10) });
  const u: AuthUser = { id: ownerUser.id, name: ownerUser.name, username: ownerUser.username, roles: ['Owner'], isOwner: true, permissions: ALL_PERMISSIONS, warehouseIds: null };

  const get = <T>(c: new (...a: any[]) => T) => app.get(c, { strict: false });
  const settings = get(SettingsController), products = get(ProductsController), suppliers = get(SuppliersController), purchases = get(PurchasesController);
  const supPay = get(SupplierPaymentsController), expenses = get(ExpensesController), accountsCtl = get(AccountsController), cod = get(CodController);
  const svc = get(OrdersService), couriers = get(CourierService), sms = get(SmsService), stock = get(StockService);

  // ── ব্যবসার তথ্য, SMS (পরীক্ষা mode), courier ──
  await ds.getRepository(Setting).save({ key: 'business', value: { name: 'চাষী বাড়ি (Chashi Bari)', phone: '01711-000000', email: 'hello@chashibari.example', address: 'বাড়ি ১২, রোড ৫, মিরপুর ১০, ঢাকা ১২১৬', website: 'facebook.com/chashibari', logo: null } });
  const smsDefaults = await sms.settings();
  await sms.save({ enabled: true, provider: 'log', events: { ...smsDefaults.events, order_delivered: { ...smsDefaults.events.order_delivered, on: true } } }, {});
  const sf = await settings.createCourier({ provider: 'steadfast', name: 'Steadfast', isDefault: true, credentials: { apiKey: 'demo-key', secretKey: 'demo-secret' } });
  const pa = await settings.createCourier({ provider: 'pathao', name: 'Pathao', credentials: { clientId: 'demo', clientSecret: 'demo', username: 'demo@example.com', password: 'demo', storeId: '1' }, options: { deliveryType: '48', itemType: '2' } });
  const rx = await settings.createCourier({ provider: 'redx', name: 'RedX', credentials: { apiToken: 'demo-token' } });
  const sundarban = await settings.createCourier({ provider: 'manual', name: 'সুন্দরবন কুরিয়ার (হাতে)', note: 'জেলা শহরে condition-এ পাঠানো' });
  const courierList = [sf, sf, sf, pa, pa, rx, sundarban];

  const wh = await ds.getRepository(Warehouse).findOneByOrFail({ isDefault: true });
  const acc = Object.fromEntries((await ds.getRepository(Account).find()).map((a) => [a.name, a]));
  const lookup = async (type: string, label: string) => ds.getRepository(Lookup).findOneByOrFail({ type, label });
  const sources = await ds.getRepository(Lookup).find({ where: { type: 'order_source' } });
  const src = (l: string) => sources.find((s) => s.label === l)!;
  const zones = await ds.query(`SELECT id, name, charge::float AS charge FROM delivery_zone ORDER BY "sortOrder"`);

  // ── পণ্য ──
  const variants: { id: number; price: number; wholesale: number; weight: number; cost: number; name: string }[] = [];
  for (const p of PRODUCTS) {
    const r: any = await products.create({
      name: p.name, categoryId: (await lookup('category', p.cat)).id, unitId: (await lookup('unit', p.unit)).id,
      variants: p.v.map(([name, sellPrice, weightGrams, wholesalePrice]) => ({ name, sellPrice, weightGrams, wholesalePrice, minStock: 5 })),
    }, u);
    r.variants.forEach((v: any, i: number) => variants.push({ id: v.id, price: p.v[i][1], wholesale: p.v[i][3], weight: p.v[i][2], cost: p.cost[i] ?? p.cost[0], name: `${p.name} ${p.v[i][0]}` }));
  }
  console.log(`পণ্য: ${PRODUCTS.length}টা (${variants.length} size)`);

  // ── Supplier ও কেনা (৪ সপ্তাহ আগে থেকে) ──
  const sup = [
    await suppliers.create({ name: 'মানিকগঞ্জ ডেইরি ফার্ম', phone: '01712345601', address: 'মানিকগঞ্জ', openingDue: 0 }, u),
    await suppliers.create({ name: 'সুন্দরবন মধু সংগ্রহ কেন্দ্র', phone: '01812345602', address: 'শ্যামনগর, সাতক্ষীরা', openingDue: 0 }, u),
    await suppliers.create({ name: 'দিনাজপুর চাল ও ডাল আড়ত', phone: '01912345603', address: 'দিনাজপুর', openingDue: 0 }, u),
  ] as any[];
  const bySup = [[0, 1], [2, 3, 4, 5], [6, 7, 8, 9, 10, 11, 12, 13, 14]];
  for (const [round, ago] of [[0, 28], [1, 14]] as const) {
    for (let s = 0; s < sup.length; s++) {
      const items = bySup[s].filter((i) => variants[i]).map((i) => ({ variantId: variants[i].id, quantity: round === 0 ? int(14, 22) : int(8, 14), unitPrice: variants[i].cost }));
      const total = items.reduce((a, i) => a + i.quantity * i.unitPrice, 0);
      await purchases.create({ supplierId: sup[s].id, warehouseId: wh.id, date: dayAgo(ago - s), otherCost: 300 + s * 150, items, payment: { amount: Math.round(total * (round === 0 ? 1 : 0.6) / 100) * 100, accountId: (acc.Bank ?? acc.Cash).id } }, u);
    }
  }
  console.log('কেনা: ৬টা');

  // ── অনলাইন অর্ডার: গত ২৫ দিন ──
  const people: { name: string; phone: string; address: string; district: string }[] = [];
  for (let i = 0; i < 34; i++) {
    const [address, district] = pick(PLACES);
    people.push({ name: `${pick(FIRST)} ${pick(LAST)}`, phone: `01${pick(['3', '5', '6', '7', '8', '9'])}${String(10000000 + int(0, 89999999)).slice(0, 8)}`, address: `বাসা ${int(1, 80)}, ${address}`, district });
  }
  const tx = <T>(f: (em: EntityManager) => Promise<T>) => ds.transaction(f);
  const orderLines = () => {
    const n = rnd() < 0.55 ? 1 : rnd() < 0.8 ? 2 : 3;
    const used = new Set<number>();
    const lines = [];
    while (lines.length < n) { const v = pick(variants); if (used.has(v.id)) continue; used.add(v.id); lines.push({ variantId: v.id, quantity: rnd() < 0.8 ? 1 : 2, unitPrice: v.price }); }
    return lines;
  };
  const counts: Record<string, number> = {};
  const delivered: { id: number; courierId: number; ago: number }[] = [];
  for (let ago = 25; ago >= 0; ago--) {
    const perDay = ago === 0 ? 0 : int(2, 4);
    for (let k = 0; k < perDay; k++) {
      const c = pick(people);
      const zone = c.district === 'ঢাকা' ? zones[0] : ['নারায়ণগঞ্জ', 'গাজীপুর'].includes(c.district) ? zones[1] : zones[2];
      const advance = rnd() < 0.2 ? [{ accountId: acc.bKash.id, amount: zone.charge }] : [];
      const date = dayAgo(ago);
      const o: any = await tx((em) => svc.create(em, {
        channel: 'online', date, warehouseId: wh.id, zoneId: zone.id, sourceId: pick([src('Facebook'), src('Facebook'), src('Facebook'), src('WhatsApp'), src('ফোন'), src('Website')]).id,
        customer: c, items: orderLines(), deliveryCharge: zone.charge, discount: rnd() < 0.15 ? 50 : 0, confirm: true, payments: advance,
      } as any, u));
      // পুরনো অর্ডার শেষ, নতুনগুলো পথে বা অপেক্ষায়
      const courier = c.district === 'ঢাকা' ? pick(courierList.slice(0, 6)) : pick(courierList);
      const r = rnd();
      let status = 'confirmed';
      if (ago >= 4 || (ago >= 2 && r < 0.7)) {
        await tx((em) => svc.ship(em, o.id, { courierId: courier.id, trackingCode: courier.provider === 'manual' ? `SB${int(100000, 999999)}` : `${courier.provider.slice(0, 2).toUpperCase()}${int(1000000, 9999999)}`, courierCharge: zone.charge - 10, packagingCost: 15, date: dayAgo(Math.max(ago - 1, 0)) }, u));
        status = 'shipped';
        if (ago >= 4) {
          const fate = rnd();
          if (fate < 0.1) {
            await tx((em) => svc.markReturned(em, o.id, { date: dayAgo(ago - 3), returnCharge: 30 }, u));
            status = 'returned';
            if (ago >= 8) {
              const full = await tx((em) => svc.load(em, o.id));
              await tx((em) => svc.receiveReturn(em, o.id, { lines: full.items.map((i) => ({ itemId: i.id, good: Number(i.quantity), damaged: 0 })) }, u));
            }
          } else {
            await tx((em) => svc.deliver(em, o.id, { date: dayAgo(ago - int(2, 3)) }, u));
            status = 'delivered';
          }
          delivered.push({ id: o.id, courierId: courier.id, ago });
        }
      } else if (rnd() < 0.15) {
        await tx((em) => svc.cancel(em, o.id, { reason: 'Customer ফোন ধরেননি, ৩ বার চেষ্টা' }, u));
        status = 'cancelled';
      }
      counts[status] = (counts[status] ?? 0) + 1;
    }
  }
  // ২টা বাতিল (customer ফোন ধরেননি / অর্ডার ফেরত নিয়েছেন)
  for (const [k, reason] of [[6, 'Customer ফোন ধরেননি, ৩ বার চেষ্টা'], [7, 'Customer বললেন পরে নেবেন']] as const) {
    const c = people[k];
    const o: any = await tx((em) => svc.create(em, { channel: 'online', date: dayAgo(k - 4), warehouseId: wh.id, zoneId: zones[0].id, sourceId: src('Facebook').id, customer: c, items: orderLines(), deliveryCharge: zones[0].charge, discount: 0, confirm: false } as any, u));
    await tx((em) => svc.cancel(em, o.id, { reason }, u));
    counts.cancelled = (counts.cancelled ?? 0) + 1;
  }
  // আজকের অর্ডার: কয়েকটা pending (ফোনে confirm বাকি), কয়েকটা demo courier-এ পাঠানো
  for (let k = 0; k < 6; k++) {
    const c = people[k];
    const zone = c.district === 'ঢাকা' ? zones[0] : zones[2];
    const o: any = await tx((em) => svc.create(em, { channel: 'online', date: dayAgo(0), warehouseId: wh.id, zoneId: zone.id, sourceId: src('Facebook').id, customer: c, items: orderLines(), deliveryCharge: zone.charge, discount: 0, confirm: k >= 2 } as any, u));
    if (k >= 4) await couriers.send({ courierId: sf.id, ids: [o.id] }, u);
    counts[k < 2 ? 'pending' : k < 4 ? 'confirmed' : 'shipped (demo courier)'] = (counts[k < 2 ? 'pending' : k < 4 ? 'confirmed' : 'shipped (demo courier)'] ?? 0) + 1;
  }
  console.log('অনলাইন অর্ডার:', JSON.stringify(counts));

  // ── দোকানে বিক্রি ও wholesale ──
  for (let ago = 20; ago >= 0; ago -= int(1, 2)) {
    for (let k = 0; k < int(1, 2); k++) {
      const lines = orderLines();
      const total = lines.reduce((a, l) => a + l.quantity * l.unitPrice, 0);
      await tx((em) => svc.create(em, { channel: 'pos', date: dayAgo(ago), warehouseId: wh.id, items: lines, deliveryCharge: 0, discount: 0, payments: [{ accountId: (rnd() < 0.6 ? acc.Cash : acc.bKash).id, amount: total }] } as any, u));
    }
  }
  const shops = [
    { name: 'মা-বাবা জেনারেল স্টোর', phone: '01711987001', address: 'শ্যামলী, ঢাকা', district: 'ঢাকা' },
    { name: 'সততা অর্গানিক শপ', phone: '01811987002', address: 'বনশ্রী, ঢাকা', district: 'ঢাকা' },
  ];
  for (const [i, s] of shops.entries()) {
    const lines = [0, 2, 4].map((vi) => ({ variantId: variants[vi + i].id, quantity: int(5, 10), unitPrice: variants[vi + i].wholesale }));
    const total = lines.reduce((a, l) => a + l.quantity * l.unitPrice, 0);
    await tx((em) => svc.create(em, { channel: 'wholesale', date: dayAgo(10 - i * 4), warehouseId: wh.id, customer: s, items: lines, deliveryCharge: 0, discount: 0, payments: [{ accountId: acc.Cash.id, amount: Math.round(total * (i === 0 ? 1 : 0.5)) }] } as any, u));
  }
  console.log('দোকান ও wholesale বিক্রি হয়েছে');

  // ── Courier payout: ৮ দিনের পুরনো delivered/returned গুলোর টাকা এসেছে ──
  for (const c of [sf, pa, rx, sundarban]) {
    const rows: any[] = await cod.unsettled(String(c.id));
    const old = rows.filter((r) => delivered.find((d) => d.id === r.id && d.ago >= 9));
    if (old.length) await cod.create({ date: dayAgo(3), courierId: c.id, accountId: (c.id === sundarban.id ? acc.Cash : acc.Bank ?? acc.bKash).id, reference: `PAY-${int(10000, 99999)}`, items: old.map((r) => ({ orderId: r.id, amount: r.net })) }, u);
  }

  // ── খরচ ──
  const ex = async (label: string, amount: number, ago: number, payee: string, a = acc.Cash) =>
    expenses.create({ date: dayAgo(ago), typeId: (await lookup('expense_type', label)).id, accountId: a.id, amount, payee }, u);
  await ex('অফিস ভাড়া', 15000, 24, 'বাড়িওয়ালা', acc.Bank ?? acc.Cash);
  await ex('বেতন', 12000, 22, 'রফিক (packing)', acc.bKash);
  await ex('Facebook Ads', 3500, 18, 'Meta', acc.bKash);
  await ex('Facebook Ads', 4000, 8, 'Meta', acc.bKash);
  await ex('Packaging', 2200, 15, 'বাক্স ও টেপ');
  await ex('বিদ্যুৎ ও ইন্টারনেট', 1800, 12, 'DESCO + ISP');
  await ex('যাতায়াত', 600, 5, 'courier office-এ মাল দেওয়া');
  // Cash-এ শুরুর টাকা আর supplier-কে বাকি শোধ
  await accountsCtl.adjust(acc.Cash.id, { date: dayAgo(29), amount: 30000, note: 'শুরুর cash' }, u);
  await accountsCtl.adjust((acc.Bank ?? acc.Cash).id, { date: dayAgo(29), amount: 300000, note: 'শুরুর ব্যাংক balance' }, u);
  await accountsCtl.adjust(acc.bKash.id, { date: dayAgo(29), amount: 25000, note: 'শুরুর bKash balance' }, u);
  await supPay.create({ supplierId: sup[2].id, date: dayAgo(6), accountId: (acc.Bank ?? acc.Cash).id, amount: 10000, note: 'আংশিক পরিশোধ' }, u).catch((e: any) => console.warn('supplier payment:', e?.response?.message ?? e?.message));

  // ── সময় ঠিক করা: ইতিহাসে আজকের সময় না দেখিয়ে অর্ডারের দিনের সময় ──
  await ds.query(`UPDATE sales_order SET "createdAt" = (date + time '09:00' + (id % 9) * interval '73 minutes') WHERE date < (now() AT TIME ZONE 'Asia/Dhaka')::date`);
  await ds.query(`UPDATE sales_order SET "confirmedAt" = "createdAt" + interval '40 minutes' WHERE "confirmedAt" IS NOT NULL AND date < (now() AT TIME ZONE 'Asia/Dhaka')::date`);
  await ds.query(`UPDATE sales_order o SET "shippedAt" = o."createdAt" + interval '1 day 2 hours' WHERE "shippedAt" IS NOT NULL AND o."consignmentId" IS NULL`);
  await ds.query(`UPDATE sales_order SET "closedAt" = ("saleDate" + time '16:30') AT TIME ZONE 'Asia/Dhaka' WHERE "closedAt" IS NOT NULL AND "saleDate" IS NOT NULL`);
  await ds.query(`UPDATE order_event e SET "createdAt" = CASE
      WHEN e."toStatus" IN ('pending', 'confirmed') AND e."fromStatus" IS NULL THEN o."createdAt"
      WHEN e."toStatus" = 'confirmed' THEN o."confirmedAt"
      WHEN e."toStatus" = 'shipped' AND e."fromStatus" <> 'shipped' THEN o."shippedAt"
      WHEN e."toStatus" IN ('delivered', 'partial', 'returned', 'cancelled', 'completed') AND e."fromStatus" IS DISTINCT FROM e."toStatus" THEN COALESCE(o."closedAt", o."createdAt")
      ELSE COALESCE(o."closedAt", o."shippedAt", o."createdAt") + interval '2 days' END
    FROM sales_order o WHERE o.id = e."orderId" AND o."consignmentId" IS NULL`);
  // SMS: সারিতে থাকাগুলো পাঠানো (পরীক্ষা mode), তারপর সময় মেলানো
  while ((await sms.flush(200)) > 0);
  await ds.query(`UPDATE sms_log l SET "createdAt" = CASE l.event WHEN 'order_confirmed' THEN o."confirmedAt" WHEN 'order_shipped' THEN o."shippedAt" ELSE COALESCE(o."closedAt", o."createdAt") END
    FROM sales_order o WHERE o.id = l."orderId" AND o."consignmentId" IS NULL`);
  const [{ n: smsN }] = await ds.query(`SELECT COUNT(*)::int AS n FROM sms_log`);
  console.log(`SMS (পরীক্ষা mode): ${smsN}টা`);

  // stock ঠিক আছে কি না একবার দেখা (মাইনাস না)
  const [{ n: neg }] = await ds.query(`SELECT COUNT(*)::int AS n FROM stock_level WHERE "onHand" < 0`);
  if (neg) console.warn(`সতর্কতা: ${neg}টা stock মাইনাসে`);
  void stock;
  await app.close();
  console.log(`\nDemo তৈরি। Login: demo / ${demoPass}`);
}

main().catch((e) => { console.error('✖', e?.response?.message ?? e?.message ?? e); process.exit(1); });
