/**
 * চালু server-এর বিরুদ্ধে দ্রুত end-to-end যাচাই (খালি dev database-এ, seed-এর পর):
 *   npm run start:dev   (অন্য terminal-এ)
 *   npm run smoke
 * Data তৈরি করে — production-এ চালাবেন না।
 */
import 'dotenv/config';
import assert from 'node:assert/strict';

const B = `http://localhost:${process.env.PORT || 3000}/api`;
let token = '';
async function call(method: string, path: string, body?: any, t = token) {
  const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => null);
  return { status: r.status, data };
}
const ok = async (method: string, path: string, body?: any, t?: string) => {
  const r = await call(method, path, body, t);
  if (r.status >= 300) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
const step = (s: string) => console.log('✔', s);

async function main() {
  token = (await ok('POST', '/auth/login', { username: process.env.ADMIN_USER || 'admin', password: process.env.ADMIN_PASS })).token;
  const me = await ok('GET', '/auth/me');
  assert.equal(me.isOwner, true); step(`login: ${me.roles}`);

  const cat = (await ok('GET', '/lookups?type=category'))[0];
  const unit = (await ok('GET', '/lookups?type=unit'))[0];
  const cash = (await ok('GET', '/accounts'))[0];
  const wh = (await ok('GET', '/warehouses'))[0];
  const wh2 = await ok('POST', '/warehouses', { name: 'বগুড়া শাখা' });
  step(`গুদাম: ${wh.name}, ${wh2.name} (${wh2.code})`);

  const courier = await ok('POST', '/couriers', { provider: 'steadfast', name: 'Steadfast main', credentials: { apiKey: 'abcd1234key', secretKey: 'secretXYZ9' } });
  assert.equal(courier.credentials.apiKey, '••••4key'); step('courier key লুকানো থাকে');

  const p = await ok('POST', '/products', { name: 'গাওয়া ঘি', categoryId: cat.id, unitId: unit.id, variants: [{ name: '২৫০ গ্রাম', sellPrice: 420 }, { name: '৫০০ গ্রাম', sellPrice: 800, barcode: `89${Date.now()}` }] });
  assert.equal(p.variants.length, 2); step(`পণ্য: ${p.code} → ${p.variants.map((v: any) => v.sku)}`);
  const found = await ok('GET', `/products/variants/search?q=${encodeURIComponent(p.variants[1].barcode)}&warehouseId=${wh.id}`);
  assert.equal(found[0].id, p.variants[1].id); step('barcode দিয়ে খোঁজা');

  const sup = await ok('POST', '/suppliers', { name: 'করিম ডেইরি', phone: '+880 1711-' + String(Date.now()).slice(-6) });
  assert.match(sup.phone, /^01711/); step(`supplier ফোন: ${sup.phone}`);

  const pu = await ok('POST', '/purchases', { supplierId: sup.id, warehouseId: wh.id, date: today, otherCost: 100, items: [{ variantId: p.variants[1].id, quantity: 10, unitPrice: 600 }], payment: { amount: 2000, accountId: cash.id } });
  step(`কেনা: ${pu.code}`);
  const levels = await ok('GET', `/stock/levels?q=${encodeURIComponent('ঘি')}`);
  const lv = levels.rows.find((r: any) => r.id === p.variants[1].id);
  assert.equal(lv.onHand, 10); assert.equal(lv.avgCost, 610); step('stock 10, গড় দাম 610 (600 + গাড়িভাড়া 10)');

  const tr = await ok('POST', '/transfers', { fromWarehouseId: wh.id, toWarehouseId: wh2.id, date: today, items: [{ variantId: p.variants[1].id, quantity: 4 }] });
  await ok('POST', `/transfers/${tr.id}/receive`, { date: today });
  step(`transfer ${tr.code} গ্রহণ`);

  const s = await ok('GET', `/suppliers/${sup.id}`);
  assert.equal(s.due, 4100); step(`supplier বাকি ${s.due}`);
  const dash = await ok('GET', '/dashboard');
  assert.ok(dash.stockValue >= 6100); step(`dashboard: stock মূল্য ${dash.stockValue}`);

  // ── Phase 3: বিক্রি ও টাকা ──
  const v = p.variants[1];
  const zone = (await ok('GET', '/delivery-zones')).find((z: any) => z.isDefault);
  const phone = '017' + String(Date.now()).slice(-8);
  const ord = await ok('POST', '/orders', { channel: 'online', date: today, warehouseId: wh.id, zoneId: zone.id, deliveryCharge: zone.charge, discount: 0, confirm: true,
    customer: { name: 'Smoke ক্রেতা', phone, address: 'মিরপুর, ঢাকা', district: 'ঢাকা' }, items: [{ variantId: v.id, quantity: 2, unitPrice: 800 }], payments: [{ accountId: cash.id, amount: 100 }] });
  assert.equal(ord.status, 'confirmed'); step(`অনলাইন অর্ডার ${ord.code}: মোট ${ord.total}, advance ${ord.paid}`);
  const byPhone = await ok('GET', `/customers/by-phone/${phone}`);
  assert.equal(byPhone.stats.orders, 1); step('ফোনে customer ও তার হিসাব পাওয়া যায়');
  const cour = (await ok('GET', '/couriers/options'))[0];
  await ok('POST', `/orders/${ord.id}/ship`, { courierId: cour.id, trackingCode: 'SM1', courierCharge: 60 });
  await ok('POST', `/orders/${ord.id}/deliver`, { date: today, codCharge: 10 });
  const od = await ok('GET', `/orders/${ord.id}`);
  assert.equal(od.codCollected, od.total - 100); assert.equal(od.profit, od.total - 2 * 610 - 70); step(`delivered: লাভ ${od.profit}`);
  const un = await ok('GET', `/cod/unsettled?courierId=${cour.id}`);
  const mine = un.find((r: any) => r.id === ord.id);
  const bkash = (await ok('GET', '/accounts')).find((a: any) => a.type === 'mobile') ?? cash;
  const before = (await ok('GET', '/accounts')).find((a: any) => a.id === bkash.id).balance;
  await ok('POST', '/cod/payouts', { date: today, courierId: cour.id, accountId: bkash.id, reference: 'SMOKE', items: [{ orderId: ord.id, amount: mine.net }] });
  const after = (await ok('GET', '/accounts')).find((a: any) => a.id === bkash.id).balance;
  assert.equal(Math.round((after - before) * 100) / 100, mine.net); step(`COD payout ${mine.net} → ${bkash.name}`);
  const pos = await ok('POST', '/orders', { channel: 'pos', date: today, warehouseId: wh.id, items: [{ variantId: v.id, quantity: 1, unitPrice: 800 }], payments: [{ accountId: cash.id, amount: 800 }] });
  assert.equal(pos.status, 'completed'); step(`দোকানে বিক্রি ${pos.code}`);
  const types = await ok('GET', '/lookups?type=expense_type');
  await ok('POST', '/expenses', { date: today, typeId: types[0].id, accountId: cash.id, amount: 250, payee: 'smoke' });
  const pl = await ok('GET', `/reports/profit?from=${today}&to=${today}`);
  assert.ok(pl.total.revenue >= od.finalTotal + 800); assert.ok(pl.total.expenses >= 250); step(`লাভ-ক্ষতি: বিক্রি ${pl.total.revenue}, নিট ${pl.total.netProfit}`);
  const d2 = await ok('GET', '/dashboard');
  assert.ok(d2.sales.todaySales >= od.finalTotal + 800); step(`dashboard: আজকের বিক্রি ${d2.sales.todaySales}`);

  // ── Phase 4: courier API (webhook) ও SMS — বাইরের কোনো server-এ যায় না ──
  const allC = await ok('GET', '/couriers');
  const sfAcc = allC.find((c: any) => c.id === courier.id);
  const prevDefault = allC.find((c: any) => c.isDefault);
  assert.ok(sfAcc.hasApi && sfAcc.webhookPath && sfAcc.webhookToken); step('API courier-এর webhook URL তৈরি');
  const man = await ok('POST', '/couriers', { provider: 'manual', name: `হাতে ${Date.now() % 1000}`, isDefault: true });
  assert.equal(man.webhookPath, null); assert.equal(man.isDefault, true); step('হাতের courier: webhook নেই, default করা যায়');
  if (prevDefault) await ok('PUT', `/couriers/${prevDefault.id}`, { isDefault: true });
  const smsBefore = await ok('GET', '/sms/settings');
  await ok('PUT', '/sms/settings', { enabled: true, provider: 'log', events: smsBefore.events, creds: {} });
  const o4 = await ok('POST', '/orders', {
    channel: 'online', date: today, warehouseId: wh.id, confirm: true, deliveryCharge: 60, discount: 0,
    customer: { name: 'সাকিব', phone: '0171' + String(Date.now()).slice(-7), address: 'বাড়ি ৪, রোড ৭, ধানমন্ডি, ঢাকা' }, items: [{ variantId: v.id, quantity: 1, unitPrice: 800 }],
  });
  await ok('POST', `/orders/${o4.id}/ship`, { courierId: courier.id, trackingCode: `SMK${Date.now() % 1e6}` });
  const hook = (path: string, b: any) => fetch(B.replace(/\/api$/, '') + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  assert.equal((await hook('/api/courier-webhook/not-a-token', {})).status, 404); step('ভুল webhook token → 404');
  const wb = { notification_type: 'delivery_status', invoice: o4.code, consignment_id: 1, status: 'delivered', cod_amount: 860, delivery_charge: 65 };
  assert.equal((await hook(sfAcc.webhookPath, wb)).status, 200);
  await hook(sfAcc.webhookPath, wb);
  const o4d = await ok('GET', `/orders/${o4.id}`);
  assert.equal(o4d.status, 'delivered'); assert.equal(o4d.courierCharge, 65); assert.equal(o4d.courierNet, 795);
  assert.equal(o4d.events.filter((e: any) => e.to === 'delivered').length, 1); step('Steadfast webhook → delivered, charge 65; দুবার এলেও একবার');
  let sent: any[] = [];
  for (let i = 0; i < 30 && sent.length < 2; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    sent = (await ok('GET', `/sms/logs?orderId=${o4.id}`)).rows.filter((r: any) => r.status === 'sent');
  }
  assert.ok(sent.some((r) => r.event === 'order_confirmed') && sent.some((r) => r.event === 'order_shipped'), JSON.stringify(sent));
  step(`SMS (পরীক্ষা mode): ${sent.map((r) => r.event).join(', ')}`);
  await ok('PUT', '/sms/settings', { enabled: smsBefore.enabled, provider: smsBefore.provider, events: smsBefore.events, creds: {} });

  const roles = await ok('GET', '/roles');
  const packing = roles.find((r: any) => r.name === 'Packing');
  const copy = await ok('POST', `/roles/${packing.id}/copy`);
  await ok('PUT', `/roles/${copy.id}`, { name: copy.name, permissions: [...copy.permissions, 'stock.adjust', 'orders.view'] });
  step(`role copy: ${copy.name}`);
  const uname = `rafi${Date.now() % 100000}`;
  await ok('POST', '/users', { name: 'Rafi', username: uname, password: 'packing123', roleIds: [copy.id], warehouseIds: [wh2.id] });
  const t2 = (await ok('POST', '/auth/login', { username: uname, password: 'packing123' })).token;
  const sp = await ok('GET', '/products', undefined, t2);
  assert.ok(!('avgCost' in sp.rows[0].variants[0])); step('staff ক্রয় মূল্য দেখে না');
  assert.equal((await call('POST', '/purchases', {}, t2)).status, 403); step('staff কেনা লিখতে পারে না (403)');
  const other = await call('POST', '/stock/adjustments', { type: 'wastage', warehouseId: wh.id, date: today, lines: [{ variantId: p.variants[1].id, quantity: 1 }] }, t2);
  assert.equal(other.status, 403); step('অন্য গুদামে staff আটকায় (403)');
  assert.equal((await call('GET', `/orders/${ord.id}`, undefined, t2)).status, 404); step('অন্য গুদামের অর্ডার staff দেখে না');
  assert.equal((await call('POST', '/orders', { channel: 'pos' }, t2)).status, 403); step('packing staff দোকানে বিক্রি করতে পারে না (403)');
  assert.equal((await call('GET', '/reports/profit', undefined, t2)).status, 403); step('staff লাভ-ক্ষতি দেখে না (403)');
  const accs = await ok('GET', '/accounts', undefined, t2);
  assert.ok(!('balance' in accs[0])); step('staff account-এর balance দেখে না');
  assert.equal((await call('GET', '/sms/settings', undefined, t2)).status, 403); step('packing staff SMS settings দেখে না (403)');
  assert.equal((await call('POST', '/sms/send', { phone: '01711000000', message: 'x' }, t2)).status, 403); step('packing staff হাতে SMS পাঠাতে পারে না (403)');
  assert.equal((await call('GET', '/couriers', undefined, t2)).status, 403); step('staff courier key দেখে না (403)');

  const owner = roles.find((r: any) => r.isOwner);
  const users = await ok('GET', '/users');
  const admin = users.find((x: any) => x.roles.some((r: any) => r.id === owner.id));
  const last = await call('PUT', `/users/${admin.id}`, { name: admin.name, roleIds: [packing.id], active: true });
  assert.equal(last.status, 400); step(`শেষ Owner রক্ষা: ${last.data.message}`);
  const audit = await ok('GET', '/audit?q=couriers&pageSize=50');
  const withKey = audit.rows.find((r: any) => r.body && 'credentials' in r.body);
  assert.equal(withKey.body.credentials, '***');
  assert.ok(!audit.rows.some((r: any) => String(r.path).includes('courier-webhook'))); step('audit log-এ key লুকানো');
  console.log('\nসব ঠিক আছে');
}
main().catch((e) => { console.error('✖', e.message); process.exit(1); });
