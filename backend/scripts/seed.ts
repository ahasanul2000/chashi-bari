import 'reflect-metadata';
import * as bcrypt from 'bcryptjs';
import * as ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';
import { dbOptions } from '../src/data-source';
import { Lookup, Product, ProductVariant, Role, User, Warehouse } from '../src/entities';
import { LOOKUP_TYPES } from '../src/modules/settings/registry';
import { DEFAULT_ROLES } from '../src/permissions';

/**
 * প্রথমবার চালানোর জন্য (বারবার চালালেও ক্ষতি নেই — যা আছে তা বদলায় না):
 *   npm run seed                       → migration, role, Owner user, default গুদাম, তালিকা
 *   npm run seed -- products.xlsx      → সাথে Excel থেকে পণ্যের তালিকা ("1. পণ্য" sheet)
 */
const ds = new DataSource(dbOptions());

const val = (c: ExcelJS.Cell) => { const v: any = c.value; if (v && typeof v === 'object') return v.result ?? v.text ?? null; return v; };
const str = (v: any) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);

async function main() {
  await ds.initialize();
  const ran = await ds.runMigrations();
  if (ran.length) console.log(`Migration চলেছে: ${ran.map((m) => m.name).join(', ')}`);

  // ১) Role — আগে থেকে থাকলে বদলানো হয় না
  const roles = ds.getRepository(Role);
  for (const r of DEFAULT_ROLES) {
    if (!(await roles.findOne({ where: { name: r.name } }))) await roles.save(roles.create({ name: r.name, description: r.description, permissions: r.permissions, isOwner: !!r.isOwner }));
  }

  // ২) Owner user
  const users = ds.getRepository(User);
  const adminName = (process.env.ADMIN_USER || 'admin').toLowerCase();
  if (!(await users.findOne({ where: { username: adminName } }))) {
    const pass = process.env.ADMIN_PASS;
    if (!pass || pass.length < 8) throw new Error('.env-এ ADMIN_PASS দিন (কমপক্ষে ৮ অক্ষর)');
    const owner = await roles.findOneByOrFail({ isOwner: true });
    await users.save(users.create({ name: 'Owner', username: adminName, roles: [owner], warehouses: [], passwordHash: await bcrypt.hash(pass, 10) }));
    console.log(`Owner user তৈরি: ${adminName} — প্রথম login-এর পর password বদলান`);
  }

  // ৩) Default গুদাম
  const wh = ds.getRepository(Warehouse);
  if (!(await wh.count())) {
    await ds.query(`INSERT INTO sequence ("key", "value") VALUES ('W', 1) ON CONFLICT ("key") DO NOTHING`);
    await wh.save(wh.create({ code: 'W01', name: 'প্রধান গুদাম', isDefault: true }));
  }

  // ৪) Dynamic তালিকা (শুধু খালি ধরনে)
  const lk = ds.getRepository(Lookup);
  for (const t of LOOKUP_TYPES) {
    if (await lk.count({ where: { type: t.type } })) continue;
    await lk.save(t.defaults.map((label, i) => lk.create({ type: t.type, label, sortOrder: i })));
  }

  // ৫) Excel থেকে পণ্যের তালিকা (দাম ও stock নয় — সেগুলো app-এ "শুরুর stock" দিয়ে)
  const file = process.argv[2];
  if (file) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(file);
    const sheet = wb.getWorksheet('1. পণ্য');
    if (!sheet) throw new Error('"1. পণ্য" sheet পাওয়া যায়নি');
    let n = 0;
    await ds.transaction(async (em) => {
      for (let i = 4; i <= sheet.rowCount; i++) {
        const r = sheet.getRow(i);
        const name = str(val(r.getCell(2)));
        if (!name) continue;
        if (await em.findOne(Product, { where: { name } })) continue;
        const catLabel = str(val(r.getCell(3)));
        let category = catLabel ? await em.findOne(Lookup, { where: { type: 'category', label: catLabel } }) : null;
        if (catLabel && !category) category = await em.save(em.create(Lookup, { type: 'category', label: catLabel, sortOrder: 99 }));
        const [{ value }] = await em.query(`INSERT INTO sequence ("key", "value") VALUES ('P', 1) ON CONFLICT ("key") DO UPDATE SET "value" = sequence."value" + 1 RETURNING "value"`);
        const code = 'P' + String(value).padStart(3, '0');
        const p = await em.save(em.create(Product, { code, name, category }));
        await em.save(em.create(ProductVariant, { product: p, sku: `${code}-1`, name: '', sellPrice: num(val(r.getCell(6))), minStock: num(val(r.getCell(10))) }));
        n++;
      }
    });
    console.log(`Excel থেকে ${n}টা পণ্য এসেছে (দাম ০ থাকলে app-এ ঠিক করুন)`);
  }
  await ds.destroy();
  console.log('Seed শেষ');
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
