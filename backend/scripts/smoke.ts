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
  const cash = (await ok('GET', '/lookups?type=payment_method'))[0];
  const wh = (await ok('GET', '/warehouses'))[0];
  const wh2 = await ok('POST', '/warehouses', { name: 'বগুড়া শাখা' });
  step(`গুদাম: ${wh.name}, ${wh2.name} (${wh2.code})`);

  const courier = await ok('POST', '/couriers', { provider: 'steadfast', name: 'Steadfast main', credentials: { apiKey: 'abcd1234key', secretKey: 'secretXYZ9' } });
  assert.equal(courier.credentials.apiKey, '••••4key'); step('courier key লুকানো থাকে');

  const p = await ok('POST', '/products', { name: 'গাওয়া ঘি', categoryId: cat.id, unitId: unit.id, variants: [{ name: '২৫০ গ্রাম', sellPrice: 420 }, { name: '৫০০ গ্রাম', sellPrice: 800, barcode: `89${Date.now()}` }] });
  assert.equal(p.variants.length, 2); step(`পণ্য: ${p.code} → ${p.variants.map((v: any) => v.sku)}`);
  const found = await ok('GET', `/products/variants/search?q=${encodeURIComponent(p.variants[1].barcode)}&warehouseId=${wh.id}`);
  assert.equal(found[0].id, p.variants[1].id); step('barcode দিয়ে খোঁজা');

  const sup = await ok('POST', '/suppliers', { name: 'করিম ডেইরি', phone: '+880 1711-22334' + (Date.now() % 10) });
  assert.match(sup.phone, /^01711/); step(`supplier ফোন: ${sup.phone}`);

  const pu = await ok('POST', '/purchases', { supplierId: sup.id, warehouseId: wh.id, date: today, otherCost: 100, items: [{ variantId: p.variants[1].id, quantity: 10, unitPrice: 600 }], payment: { amount: 2000, methodId: cash.id } });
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

  const roles = await ok('GET', '/roles');
  const packing = roles.find((r: any) => r.name === 'Packing');
  const copy = await ok('POST', `/roles/${packing.id}/copy`);
  await ok('PUT', `/roles/${copy.id}`, { name: copy.name, permissions: [...copy.permissions, 'stock.adjust'] });
  step(`role copy: ${copy.name}`);
  const uname = `rafi${Date.now() % 100000}`;
  await ok('POST', '/users', { name: 'Rafi', username: uname, password: 'packing123', roleIds: [copy.id], warehouseIds: [wh2.id] });
  const t2 = (await ok('POST', '/auth/login', { username: uname, password: 'packing123' })).token;
  const sp = await ok('GET', '/products', undefined, t2);
  assert.ok(!('avgCost' in sp.rows[0].variants[0])); step('staff ক্রয় মূল্য দেখে না');
  assert.equal((await call('POST', '/purchases', {}, t2)).status, 403); step('staff কেনা লিখতে পারে না (403)');
  const other = await call('POST', '/stock/adjustments', { type: 'wastage', warehouseId: wh.id, date: today, lines: [{ variantId: p.variants[1].id, quantity: 1 }] }, t2);
  assert.equal(other.status, 403); step('অন্য গুদামে staff আটকায় (403)');

  const owner = roles.find((r: any) => r.isOwner);
  const users = await ok('GET', '/users');
  const admin = users.find((x: any) => x.roles.some((r: any) => r.id === owner.id));
  const last = await call('PUT', `/users/${admin.id}`, { name: admin.name, roleIds: [packing.id], active: true });
  assert.equal(last.status, 400); step(`শেষ Owner রক্ষা: ${last.data.message}`);
  const audit = await ok('GET', '/audit?q=couriers');
  assert.equal(audit.rows[0].body.credentials, '***'); step('audit log-এ key লুকানো');
  console.log('\nসব ঠিক আছে');
}
main().catch((e) => { console.error('✖', e.message); process.exit(1); });
