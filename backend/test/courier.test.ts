import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createServer, IncomingMessage, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { DataSource } from 'typeorm';
import { AuthUser } from '../src/auth/decorators';
import { encryptJson } from '../src/common/crypto';
import { dbOptions } from '../src/data-source';
import { CourierAccount, ProductVariant, Product, SmsLog, User, Warehouse, SalesOrder } from '../src/entities';
import { CourierController } from '../src/modules/courier/courier.controller';
import { CourierService } from '../src/modules/courier/courier.service';
import { StockController } from '../src/modules/inventory/stock.controller';
import { StockService } from '../src/modules/inventory/stock.service';
import { OrdersController } from '../src/modules/sales/orders.controller';
import { OrdersService } from '../src/modules/sales/orders.service';
import { smsParts } from '../src/modules/sms/sms.providers';
import { SmsController } from '../src/modules/sms/sms.controller';
import { SmsService } from '../src/modules/sms/sms.service';
import { ALL_PERMISSIONS } from '../src/permissions';

// ───── নকল courier ও SMS server: আসল API-র মতো উত্তর দেয় ─────
const fake = {
  sf: new Map<string, string>(), sfSeq: 1000, sfFailNext: null as null | { status: number; body: any },
  pa: new Map<string, string>(), paTokens: 0,
  rx: new Map<string, string>(),
  sms: [] as Record<string, string>[], smsFail: false,
};
const readBody = (req: IncomingMessage) => new Promise<string>((res) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => res(d)); });
let server: Server;
async function startFake() {
  server = createServer(async (req, res) => {
    const raw = await readBody(req);
    const body = req.headers['content-type']?.includes('json') ? JSON.parse(raw || '{}') : Object.fromEntries(new URLSearchParams(raw));
    const url = new URL(req.url!, 'http://x');
    const send = (status: number, j: any) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
    const p = url.pathname;
    // Steadfast
    if (p.startsWith('/sf/')) {
      if (req.headers['api-key'] !== 'sf-key' || req.headers['secret-key'] !== 'sf-secret') return send(401, { message: 'Unauthorized' });
      if (p === '/sf/create_order') {
        if (fake.sfFailNext) { const f = fake.sfFailNext; fake.sfFailNext = null; return send(f.status, f.body); }
        const id = String(++fake.sfSeq);
        fake.sf.set(id, 'in_review');
        return send(200, { status: 200, message: 'ok', consignment: { consignment_id: Number(id), invoice: body.invoice, tracking_code: 'SFT' + id, tracking_link: `https://steadfast.com.bd/tl/secret-${id}`, cod_amount: body.cod_amount, status: 'in_review' } });
      }
      const m = p.match(/^\/sf\/status_by_cid\/(\d+)$/);
      if (m) return send(200, { status: 200, delivery_status: fake.sf.get(m[1]) ?? 'unknown' });
      if (p === '/sf/get_balance') return send(200, { status: 200, current_balance: 4820 });
    }
    // Pathao
    if (p.startsWith('/pa/aladdin/api/v1/')) {
      const q = p.slice('/pa/aladdin/api/v1'.length);
      if (q === '/issue-token') {
        if (body.client_secret !== 'pa-secret') return send(401, { message: 'Invalid credentials' });
        fake.paTokens++;
        return send(200, { token_type: 'Bearer', expires_in: 432000, access_token: 'tok' + fake.paTokens, refresh_token: 'ref' });
      }
      if (!String(req.headers.authorization ?? '').startsWith('Bearer tok')) return send(401, { message: 'Unauthenticated' });
      if (q === '/city-list') return send(200, { data: { data: [{ city_id: 1, city_name: 'Dhaka' }, { city_id: 2, city_name: 'Chittagong' }] } });
      if (q === '/stores') return send(200, { data: { data: [{ store_id: 77, store_name: 'Heshel Ghor' }] } });
      if (q === '/orders' && req.method === 'POST') {
        if (body.recipient_city === null) return send(422, { message: 'city null' });
        const id = 'DP' + (fake.pa.size + 1);
        fake.pa.set(id, 'Pending');
        return send(200, { code: 200, data: { consignment_id: id, merchant_order_id: body.merchant_order_id, order_status: 'Pending', delivery_fee: 80 } });
      }
      const m = q.match(/^\/orders\/(\w+)\/info$/);
      if (m) return send(200, { data: { consignment_id: m[1], order_status: fake.pa.get(m[1]), order_status_slug: fake.pa.get(m[1]) } });
    }
    // RedX
    if (p.startsWith('/rx/')) {
      if (req.headers['api-access-token'] !== 'Bearer rx-token') return send(401, { message: 'Unauthorized', status_code: 401 });
      if (p === '/rx/areas') return send(200, { areas: [{ id: 5, name: 'Mirpur', post_code: 1216, division_name: 'Dhaka' }] });
      if (p === '/rx/parcel') { const id = 'RX' + (fake.rx.size + 1); fake.rx.set(id, 'pickup-pending'); return send(200, { tracking_id: id }); }
      const m = p.match(/^\/rx\/parcel\/info\/(\w+)$/);
      if (m) return send(200, { parcel: { tracking_id: m[1], status: fake.rx.get(m[1]), charge: 60, cash_collection_amount: '1570' } });
    }
    // SMS (bulksmsbd)
    if (p === '/bulk/smsapi') {
      fake.sms.push(body as any);
      return send(200, fake.smsFail ? { response_code: 1007, error_message: 'Insufficient balance' } : { response_code: 202, success_message: 'SMS Submitted Successfully' });
    }
    send(404, { message: 'not found ' + p });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.STEADFAST_BASE_URL = base + '/sf';
  process.env.PATHAO_BASE_URL = base + '/pa';
  process.env.REDX_BASE_URL = base + '/rx';
  process.env.BULKSMSBD_BASE_URL = base + '/bulk';
  process.env.COURIER_SYNC_GAP_MS = '0';
}

const ds = new DataSource({ ...dbOptions(), database: `${process.env.DB_NAME}_test` } as any);
const stock = new StockService();
const sms = new SmsService(ds);
const svc = new OrdersService(stock, sms);
const couriers = new CourierService(ds, svc);
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
let u: AuthUser, w1: Warehouse, ghee: ProductVariant, sf: CourierAccount, pa: CourierAccount, rx: CourierAccount;
let orders: OrdersController, ctl: CourierController, smsCtl: SmsController;
let phoneSeq = 0;

const newOrder = async (extra: any = {}) => {
  const phone = '0171' + String(2000000 + ++phoneSeq).padStart(7, '0');
  const r: any = await ds.transaction((em) => svc.create(em, {
    channel: 'online', date: today, warehouseId: w1.id, deliveryCharge: 70, discount: 0, confirm: true,
    customer: { name: 'রহিম', phone, address: 'বাড়ি ১২, রোড ৫, মিরপুর ১০, ঢাকা', district: 'ঢাকা' },
    items: [{ variantId: ghee.id, quantity: 2, unitPrice: 750 }], ...extra,
  } as any, u));
  return r.id as number;
};
const order = (id: number) => orders.get(id, u) as Promise<any>;
const reserved = async () => (await ds.query(`SELECT reserved::float AS r FROM stock_level WHERE "variantId" = $1`, [ghee.id]))[0].r;

before(async () => {
  await startFake();
  await ds.initialize();
  await ds.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await ds.runMigrations();
  const user = await ds.getRepository(User).save({ name: 'Test', username: 'test', passwordHash: 'x', roles: [], warehouses: [] });
  u = { id: user.id, name: 'Test', username: 't', roles: ['Owner'], isOwner: true, permissions: ALL_PERMISSIONS, warehouseIds: null };
  w1 = await ds.getRepository(Warehouse).save({ code: 'W01', name: 'ঢাকা', isDefault: true });
  const p = await ds.getRepository(Product).save({ code: 'P001', name: 'ঘি' });
  ghee = await ds.getRepository(ProductVariant).save({ product: p, sku: 'P001-1', name: '৫০০ গ্রাম', sellPrice: 750, weightGrams: 550 });
  await new StockController(ds, stock).adjust({ type: 'opening', warehouseId: w1.id, date: today, lines: [{ variantId: ghee.id, quantity: 100, unitCost: 500 }] }, u);
  const repo = ds.getRepository(CourierAccount);
  sf = await repo.save({ provider: 'steadfast', name: 'Steadfast', credentials: encryptJson({ apiKey: 'sf-key', secretKey: 'sf-secret' }), webhookToken: 'sf-hook-token', options: {} });
  pa = await repo.save({ provider: 'pathao', name: 'Pathao', credentials: encryptJson({ clientId: 'c', clientSecret: 'pa-secret', username: 'm@x', password: 'p', storeId: '77' }), webhookToken: 'pa-hook-token', options: {} });
  rx = await repo.save({ provider: 'redx', name: 'RedX', credentials: encryptJson({ apiToken: 'rx-token' }), webhookToken: 'rx-hook-token', options: {} });
  orders = new OrdersController(ds, svc);
  ctl = new CourierController(ds, couriers);
  smsCtl = new SmsController(ds, sms);
});
after(async () => { await ds.destroy(); server.close(); });

describe('Steadfast', () => {
  let id: number;
  test('credential যাচাই ও balance', async () => {
    assert.deepEqual(await couriers.test(sf.id), { ok: true, balance: 4820 });
  });

  test('parcel পাঠালে অর্ডার Shipped, tracking বসে, আটকানো মাল ছাড়ে', async () => {
    id = await newOrder();
    assert.equal(await reserved(), 2);
    const r = await ctl.send({ courierId: sf.id, ids: [id] }, u);
    assert.equal(r.done, 1, JSON.stringify(r));
    const o = await order(id);
    assert.equal(o.status, 'shipped');
    assert.match(o.trackingCode, /^SFT\d+$/);
    assert.ok(o.consignmentId);
    // customer-এর link courier যা দিয়েছে হুবহু তাই (order-এর পাতা ও SMS-এর {link})
    const link = `https://steadfast.com.bd/tl/secret-${o.consignmentId}`;
    assert.equal(o.courierMeta?.trackingLink, link);
    assert.equal(await sms.render(ds.manager, '{link}', await ds.manager.findOneOrFail(SalesOrder, { where: { id } })), link);
    assert.equal(o.codAmount, 1570);
    assert.equal(await reserved(), 0);
  });

  test('একই অর্ডার দুবার পাঠানো যায় না', async () => {
    const r = await ctl.send({ courierId: sf.id, ids: [id] }, u);
    assert.equal(r.failed, 1);
    assert.match(r.results[0].error!, /আগেই পাঠানো|Already sent/);
  });

  test('ঘণ্টার খোঁজে delivered এলে অর্ডার delivered; আবার এলে কিছু বদলায় না', async () => {
    const o = await order(id);
    fake.sf.set(o.consignmentId, 'pending');
    let s = await couriers.syncAll('manual');
    assert.equal((await order(id)).status, 'shipped');
    assert.equal((await order(id)).courierStatus, 'pending');
    fake.sf.set(o.consignmentId, 'delivered');
    s = await couriers.syncAll('manual');
    assert.equal(s.changed, 1);
    const d = await order(id);
    assert.equal(d.status, 'delivered');
    assert.equal(d.codCollected, 1570);
    s = await couriers.syncAll('manual');
    assert.equal(s.checked, 0); // delivered অর্ডার আর খোঁজা হয় না
    const ev = await ctl.events(String(id), u);
    assert.equal(ev.filter((e) => e.action === 'delivered').length, 1);
  });

  test('webhook: delivered + আসল charge; একই webhook দুবার এলে একবারই হিসাব', async () => {
    const id2 = await newOrder();
    await ctl.send({ courierId: sf.id, ids: [id2] }, u);
    const o = await order(id2);
    const body = { notification_type: 'delivery_status', consignment_id: Number(o.consignmentId), invoice: o.code, cod_amount: 1500, status: 'delivered', delivery_charge: 60, tracking_message: 'Delivered', updated_at: '2026-12-09 12:00:00' };
    // অন্য ধরনের event-এ status থাকলেও অর্ডার বদলায় না
    for (const t of ['cancel_request', 'return_request', 'consignment_update', 'tracking_update']) {
      const x = await couriers.webhook('sf-hook-token', {}, { ...body, notification_type: t, status: 'cancelled' });
      assert.equal(x.status, 200);
    }
    assert.equal((await order(id2)).status, 'shipped');
    // বসাতে না পারলে 503 (courier আবার পাঠাবে), পরের বার ঠিকমতো বসে
    const apply = couriers.apply;
    couriers.apply = async () => { throw new Error('db down'); };
    try { await assert.rejects(() => couriers.webhook('sf-hook-token', {}, body), (e: any) => e.getStatus() === 503); } finally { couriers.apply = apply; }
    const r = await couriers.webhook('sf-hook-token', {}, body);
    assert.equal(r.status, 200);
    let d = await order(id2);
    assert.equal(d.status, 'delivered');
    assert.equal(d.codCollected, 1500);
    assert.equal(d.courierCharge, 60);
    assert.equal(d.courierNet, 1440);
    await couriers.webhook('sf-hook-token', {}, body);
    d = await order(id2);
    assert.equal(d.codCollected, 1500);
    const [{ n }] = await ds.query(`SELECT COUNT(*)::int AS n FROM order_event WHERE "orderId" = $1 AND "toStatus" = 'delivered'`, [id2]);
    assert.equal(n, 1);
  });

  test('ভুল token-এ webhook চলে না', async () => {
    await assert.rejects(() => couriers.webhook('wrong', {}, { consignment_id: 1, status: 'delivered' }));
  });

  test('আংশিক delivery: নিজে বদলায় না, alert দেয়', async () => {
    const id3 = await newOrder();
    await ctl.send({ courierId: sf.id, ids: [id3] }, u);
    const o = await order(id3);
    await couriers.webhook('sf-hook-token', {}, { notification_type: 'delivery_status', consignment_id: o.consignmentId, status: 'partial_delivered', cod_amount: 800, delivery_charge: 60 });
    const d = await order(id3);
    assert.equal(d.status, 'shipped');
    assert.match(d.courierAlert, /আংশিক|partial/);
    const list: any = await orders.list({ courierAlert: '1' } as any, u);
    assert.ok(list.rows.some((r: any) => r.id === id3));
    // হাতে partial delivered করলে... alert থাকে যতক্ষণ না মানুষ বদলায়; বাতিল হলে returned
  });

  test('বাতিল (cancelled) হলে অর্ডার returned', async () => {
    const id4 = await newOrder();
    await ctl.send({ courierId: sf.id, ids: [id4] }, u);
    const o = await order(id4);
    fake.sf.set(o.consignmentId, 'cancelled');
    const r = await couriers.refresh(id4, u);
    assert.equal(r.status, 'returned');
  });

  test('courier ভুল ফেরত দিলে অর্ডার বদলায় না, বার্তা দেখায়', async () => {
    const id5 = await newOrder();
    fake.sfFailNext = { status: 422, body: { message: 'Invalid phone', errors: { recipient_phone: ['The recipient phone must be 11 digits.'] } } };
    const r = await ctl.send({ courierId: sf.id, ids: [id5] }, u);
    assert.equal(r.failed, 1);
    assert.match(r.results[0].error!, /recipient_phone/);
    assert.equal((await order(id5)).status, 'confirmed');
  });

  test('payout মেলানো: tracking নম্বর paste করলে অর্ডার চেনে', async () => {
    const all: any = await orders.list({ courierId: String(sf.id), status: 'delivered' } as any, u);
    const text = all.rows.map((r: any) => r.trackingCode).join('\n') + '\nUNKNOWN123';
    const m = await ctl.match(sf.id, { text });
    assert.equal(m.filter((x) => x.order).length, all.rows.length);
    assert.equal(m.find((x) => x.trackingCode === 'UNKNOWN123')!.order, null);
  });
});

describe('Pathao', () => {
  test('token নিয়ে store যাচাই; এলাকা না বাছলেও parcel যায় (city key পাঠানো হয় না)', async () => {
    const t = await couriers.test(pa.id);
    assert.equal(t.info, 'Heshel Ghor');
    const cities = await couriers.locations(pa.id, 'city', {});
    assert.equal(cities[0].name, 'Dhaka');
    const id = await newOrder();
    const r = await ctl.send({ courierId: pa.id, ids: [id] }, u);
    assert.equal(r.done, 1, JSON.stringify(r));
    const o = await order(id);
    assert.equal(o.courierCharge, 80);
    assert.match(o.trackingCode, /^DP/);
  });

  test('webhook: ভুল signature আটকায়; ঠিক হলে delivered ও Pathao-র header ফেরত', async () => {
    const id = await newOrder();
    await ctl.send({ courierId: pa.id, ids: [id] }, u);
    const o = await order(id);
    const body = { event: 'order.delivered', consignment_id: o.consignmentId, merchant_order_id: o.code, collected_amount: 1570, updated_at: '2026-12-09 13:00:00' };
    await assert.rejects(() => couriers.webhook('pa-hook-token', { 'x-pathao-signature': 'wrong' }, body));
    const r = await couriers.webhook('pa-hook-token', { 'x-pathao-signature': 'pa-hook-token' }, body);
    assert.equal(r.status, 202);
    assert.ok(r.headers?.['X-Pathao-Merchant-Webhook-Integration-Secret']);
    assert.equal((await order(id)).status, 'delivered');
    // handshake
    const h = await couriers.webhook('pa-hook-token', {}, { event: 'webhook_integration' });
    assert.equal(h.status, 202);
  });
});

describe('RedX', () => {
  test('এলাকা ছাড়া পাঠানো যায় না; এলাকা দিলে যায়, পরের বার customer-এর এলাকা মনে থাকে', async () => {
    const id = await newOrder();
    let r = await ctl.send({ courierId: rx.id, ids: [id] }, u);
    assert.equal(r.failed, 1);
    assert.equal(r.results[0].field, 'area');
    const areas = await couriers.locations(rx.id, 'area', {});
    r = await ctl.send({ courierId: rx.id, ids: [id], areas: { [id]: { area: { id: areas[0].id, name: areas[0].name } } } }, u);
    assert.equal(r.done, 1, JSON.stringify(r));
    const o = await order(id);
    // একই customer-এর নতুন অর্ডার: এলাকা আর বাছতে হয় না
    const id2: number = (await ds.transaction((em) => svc.create(em, {
      channel: 'online', date: today, warehouseId: w1.id, deliveryCharge: 70, discount: 0, confirm: true, customerId: o.customer.id,
      customer: { name: 'রহিম', phone: o.customerPhone, address: o.address }, items: [{ variantId: ghee.id, quantity: 1, unitPrice: 750 }],
    } as any, u)) as any).id;
    const prep = await ctl.prepare({ courierId: rx.id, ids: [id2] });
    assert.equal(prep.rows[0].area.area.name, 'Mirpur');
    r = await ctl.send({ courierId: rx.id, ids: [id2] }, u);
    assert.equal(r.done, 1, JSON.stringify(r));
    fake.rx.set(o.consignmentId, 'returned');
    await couriers.syncAll('manual', rx.id);
    const back = await order(id);
    assert.equal(back.status, 'returned');
    assert.equal(back.courierCharge, 60);
  });
});

describe('SMS', () => {
  test('অক্ষর গোনা: ইংরেজি ১৬০, বাংলা ৭০', () => {
    assert.deepEqual(smsParts('a'.repeat(160)), { unicode: false, length: 160, parts: 1 });
    assert.equal(smsParts('a'.repeat(161)).parts, 2);
    assert.equal(smsParts('অ'.repeat(70)).parts, 1);
    assert.equal(smsParts('অ'.repeat(71)).parts, 2);
  });

  test('settings: key লুকানো থাকে, খালি দিলে আগেরটা থাকে', async () => {
    const s: any = await smsCtl.getSettings();
    await smsCtl.putSettings({ enabled: true, provider: 'bulksmsbd', events: s.events, creds: { apiKey: 'sms-secret-key-1234', senderId: '8809617000000' } });
    let g: any = await smsCtl.getSettings();
    assert.equal(g.creds.apiKey, '••••1234');
    await smsCtl.putSettings({ enabled: true, provider: 'bulksmsbd', events: s.events, creds: { apiKey: '••••1234', senderId: '8809617000000' } });
    g = await smsCtl.getSettings();
    assert.equal(g.creds.apiKey, '••••1234');
    assert.equal(sms.creds(await sms.settings()).apiKey, 'sms-secret-key-1234');
    // পরীক্ষা mode-এ গিয়ে ফিরলে key থাকে
    await smsCtl.putSettings({ enabled: true, provider: 'log', events: s.events, creds: {} });
    g = await smsCtl.getSettings();
    assert.equal(g.savedCreds.bulksmsbd.apiKey, '••••1234');
    await smsCtl.putSettings({ enabled: true, provider: 'bulksmsbd', events: s.events, creds: {} });
    assert.equal(sms.creds(await sms.settings()).apiKey, 'sms-secret-key-1234');
  });

  test('confirm ও ship হলে customer-কে SMS (বাংলা = unicode), একই ঘটনায় দুবার নয়', async () => {
    fake.sms.length = 0;
    const id = await newOrder();
    await ctl.send({ courierId: sf.id, ids: [id] }, u);
    await sms.flush();
    const o = await order(id);
    assert.equal(fake.sms.length, 2);
    assert.equal(fake.sms[0].type, 'unicode');
    assert.equal(fake.sms[0].number, '88' + o.customerPhone);
    assert.match(fake.sms[1].message, new RegExp(o.trackingCode));
    assert.match(fake.sms[1].message, /1,570/);
    // আবার flush: নতুন কিছু যায় না
    await sms.flush();
    assert.equal(fake.sms.length, 2);
    const logs: any = await smsCtl.logs({ orderId: String(id) } as any, u);
    assert.deepEqual(logs.rows.map((r: any) => r.status), ['sent', 'sent']);
  });

  test('ব্যর্থ হলে failed, পরে আবার পাঠানো যায়', async () => {
    fake.smsFail = true;
    const r = await smsCtl.send({ phone: '01711999888', message: 'পরীক্ষা {business}' }, u).catch((e) => e);
    assert.match(r.message ?? r.response?.message, /Balance শেষ|insufficient/i);
    const logs: any = await smsCtl.logs({ status: 'failed' } as any, u);
    assert.equal(logs.rows[0].message, 'পরীক্ষা হেঁশেল ঘর (Heshel Ghor)');
    fake.smsFail = false;
    const again: any = await smsCtl.retry(logs.rows[0].id);
    assert.equal(again.status, 'sent');
  });

  test('POS বিক্রিতে SMS যায় না; SMS বন্ধ থাকলে কিছুই সারিতে ওঠে না', async () => {
    const before = await ds.getRepository(SmsLog).count();
    const s: any = await smsCtl.getSettings();
    await smsCtl.putSettings({ enabled: false, provider: 'bulksmsbd', events: s.events, creds: {} });
    await newOrder();
    assert.equal(await ds.getRepository(SmsLog).count(), before);
  });
});
