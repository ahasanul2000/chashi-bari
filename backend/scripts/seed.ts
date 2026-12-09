import 'reflect-metadata';
import * as bcrypt from 'bcryptjs';
import * as dotenv from 'dotenv';
import * as ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';
import { ALL_ENTITIES, Customer, Product, Role, Supplier, User } from '../src/entities';
import { DEFAULT_ROLES } from '../src/permissions';

dotenv.config();
const ds = new DataSource({ type: 'postgres', host: process.env.DB_HOST, port: +process.env.DB_PORT, username: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME, entities: ALL_ENTITIES, synchronize: true });

const val = (c: ExcelJS.Cell) => { const v: any = c.value; if (v && typeof v === 'object') return v.result ?? v.text ?? null; return v; };
const str = (v: any) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);

async function main() {
  await ds.initialize();
  // 1) Roles — আছে হলে permission বদলানো হয় না, শুধু Owner সবসময় সব পায় (guard-এ)
  for (const r of DEFAULT_ROLES) {
    const ex = await ds.getRepository(Role).findOne({ where: { name: r.name } });
    if (!ex) await ds.getRepository(Role).save({ name: r.name, permissions: r.permissions, isSystem: r.name === 'Owner' });
  }
  // 2) Owner user
  const users = ds.getRepository(User);
  const adminName = (process.env.ADMIN_USER || 'admin').toLowerCase();
  if (!(await users.findOne({ where: { username: adminName } }))) {
    const owner = await ds.getRepository(Role).findOneByOrFail({ name: 'Owner' });
    await users.save(users.create({ name: 'Owner', username: adminName, role: owner, passwordHash: await bcrypt.hash(process.env.ADMIN_PASS || 'admin123', 10) }));
    console.log(`Owner user তৈরি: ${adminName}`);
  }
  // 3) Excel import (ঐচ্ছিক): npm run seed -- path/to/file.xlsx
  const file = process.argv[2];
  if (file) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(file);
    const sup = ds.getRepository(Supplier), cus = ds.getRepository(Customer), prod = ds.getRepository(Product);
    let ns = 0, nc = 0, np = 0;
    const s = wb.getWorksheet('8. Supplier');
    s?.eachRow({ includeEmpty: false }, (row, i) => { if (i < 4) return; });
    for (let i = 4; s && i <= s.rowCount; i++) {
      const r = s.getRow(i); const code = str(val(r.getCell(1))); if (!code || !str(val(r.getCell(2)))) continue;
      if (await sup.findOne({ where: { code } })) continue;
      await sup.save(sup.create({ code, name: str(val(r.getCell(2))), company: str(val(r.getCell(3))), phone: str(val(r.getCell(4))), location: str(val(r.getCell(5))), items: str(val(r.getCell(6))), notes: str(val(r.getCell(11))) })); ns++;
    }
    const c = wb.getWorksheet('9. Customer');
    for (let i = 4; c && i <= c.rowCount; i++) {
      const r = c.getRow(i); const code = str(val(r.getCell(1))); if (!code || !str(val(r.getCell(2)))) continue;
      if (await cus.findOne({ where: { code } })) continue;
      await cus.save(cus.create({ code, name: str(val(r.getCell(2))), phone: str(val(r.getCell(3))), district: str(val(r.getCell(4))), address: str(val(r.getCell(5))), source: str(val(r.getCell(6))), notes: str(val(r.getCell(13))) })); nc++;
    }
    const p = wb.getWorksheet('1. পণ্য');
    for (let i = 4; p && i <= p.rowCount; i++) {
      const r = p.getRow(i); const code = str(val(r.getCell(1))); if (!code || !str(val(r.getCell(2)))) continue;
      if (await prod.findOne({ where: { code } })) continue;
      const supCode = str(val(r.getCell(11)));
      const supplier = supCode ? await sup.findOne({ where: { code: supCode } }) : null;
      await prod.save(prod.create({ code, name: str(val(r.getCell(2))), category: str(val(r.getCell(3))), unit: str(val(r.getCell(4))) || 'pcs', buyPrice: num(val(r.getCell(5))), sellPrice: num(val(r.getCell(6))), openingStock: num(val(r.getCell(9))), minStock: num(val(r.getCell(10))), supplier, notes: str(val(r.getCell(13))) })); np++;
    }
    console.log(`Excel import: ${np} product, ${ns} supplier, ${nc} customer`);
  }
  await ds.destroy();
}
main().catch((e) => { console.error(e); process.exit(1); });
