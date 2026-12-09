import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import { AuthUser, can, CurrentUser, Perm } from '../auth/decorators';
import { ListQuery, like, paginate } from '../common/pagination';
import { nextSimpleCode } from '../common/sequence';
import { normalizePhone, parse, zs } from '../common/validation';
import { Customer, Lookup } from '../entities';
import { tr, ze } from '../common/i18n';

const schema = z.object({
  name: zs.text(['Customer-এর নাম', 'Customer name'], 120), phone: zs.optPhone(), district: zs.optText(60), address: zs.optText(1000),
  sourceId: zs.optId(), customerTypeId: zs.optId(), blacklisted: z.boolean().default(false), notes: zs.optText(2000),
  creditLimit: zs.optMoney(['বাকির সীমা', 'Credit limit']),
});

/** ফোন ও ঠিকানা শুধু 'customers.contact' থাকলে; নইলে শেষ ৩ অঙ্ক */
const present = (c: Customer, u: AuthUser) => {
  const contact = can(u, 'customers.contact');
  return {
    ...c,
    phone: contact ? c.phone : c.phone ? `•••••••${c.phone.slice(-3)}` : null,
    address: contact ? c.address : c.address ? '•••' : null,
    source: c.source ? { id: c.source.id, label: c.source.label } : null,
    customerType: c.customerType ? { id: c.customerType.id, label: c.customerType.label } : null,
  };
};

/** অর্ডারের সংখ্যা, ফেরত, ঝুঁকি, বাকি — অনেক customer একসাথে */
export async function customerStats(ds: DataSource | EntityManager, ids: number[]) {
  if (!ids.length) return new Map<number, any>();
  const [setting] = await ds.query(`SELECT value FROM setting WHERE key = 'orders'`);
  const riskReturns = Number(setting?.value?.riskReturns ?? 2);
  const rows = await ds.query(
    `SELECT c.id,
            COUNT(o.id)::int AS orders,
            COUNT(o.id) FILTER (WHERE o.status IN ('delivered', 'partial', 'completed'))::int AS delivered,
            COUNT(o.id) FILTER (WHERE o.status = 'returned')::int AS returned,
            COUNT(o.id) FILTER (WHERE o.status = 'cancelled')::int AS cancelled,
            COALESCE(SUM(o."finalTotal") FILTER (WHERE o.status IN ('delivered', 'partial', 'completed')), 0)::float AS spent,
            MAX(o.date) AS "lastOrder",
            (SELECT COALESCE(SUM(total), 0) FROM sales_order WHERE "customerId" = c.id AND channel <> 'online' AND status = 'completed')
            - (SELECT COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0) FROM customer_payment p LEFT JOIN sales_order so ON so.id = p."orderId"
               WHERE p."customerId" = c.id AND p."voidedAt" IS NULL AND (so.id IS NULL OR so.channel <> 'online'))::float AS due
     FROM customer c LEFT JOIN sales_order o ON o."customerId" = c.id WHERE c.id = ANY($1) GROUP BY c.id`, [ids]);
  return new Map<number, any>(rows.map((r: any) => {
    const done = r.orders - r.cancelled;
    return [r.id, { ...r, due: Math.round(Number(r.due) * 100) / 100, returnRate: r.orders ? Math.round(((r.returned + r.cancelled) / r.orders) * 100) : 0, risky: r.returned >= riskReturns, riskReturns, finished: done }];
  }));
}

const withStats = (c: any, st: any, u: AuthUser) => {
  if (!st) return c;
  const { due, ...rest } = st;
  return { ...c, stats: can(u, 'customers.balance') ? st : rest };
};

@Controller('customers')
export class CustomersController {
  constructor(private ds: DataSource) {}

  @Perm('customers.view') @Get()
  async list(@Query() q: ListQuery, @CurrentUser() u: AuthUser) {
    const qb = this.ds.getRepository(Customer).createQueryBuilder('c').leftJoinAndSelect('c.source', 'src').leftJoinAndSelect('c.customerType', 'ct');
    if (q.q) {
      const digits = normalizePhone(q.q);
      qb.andWhere(`(c.name ILIKE :q OR c.code ILIKE :q OR c.district ILIKE :q ${digits.length >= 3 ? 'OR c.phone LIKE :ph' : ''})`, { q: like(q.q), ph: `%${digits}%` });
    }
    if (q.sourceId) qb.andWhere('src.id = :s', { s: Number(q.sourceId) });
    if (q.customerTypeId) qb.andWhere('ct.id = :t', { t: Number(q.customerTypeId) });
    if (q.blacklisted === 'true') qb.andWhere('c.blacklisted = true');
    const page = await paginate(qb, q, { code: 'c.code', name: 'c.name', district: 'c.district', createdAt: 'c.createdAt' }, 'createdAt:desc');
    const st = await customerStats(this.ds, page.rows.map((c) => c.id));
    return { ...page, rows: page.rows.map((c) => withStats(present(c, u), st.get(c.id), u)) };
  }

  /** ফোন নম্বর দিয়ে খোঁজা (অর্ডার নেওয়ার সময় পুরনো customer চলে আসবে) */
  @Perm('customers.view') @Get('by-phone/:phone')
  async byPhone(@Param('phone') phone: string, @CurrentUser() u: AuthUser) {
    const c = await this.ds.getRepository(Customer).findOne({ where: { phone: normalizePhone(phone) } });
    if (!c) return null;
    const st = await customerStats(this.ds, [c.id]);
    // অর্ডার নেওয়ার সময় ঠিকানা লাগে, তাই এখানে orders.create থাকলে পুরোটা
    const full = can(u, 'orders.create') || can(u, 'customers.contact') ? { ...present(c, { ...u, permissions: [...u.permissions, 'customers.contact'] }) } : present(c, u);
    return withStats(full, st.get(c.id), u);
  }

  @Perm('customers.view') @Get(':id')
  async get(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    const c = await this.ds.getRepository(Customer).findOne({ where: { id } });
    if (!c) throw new NotFoundException();
    const st = await customerStats(this.ds, [c.id]);
    return withStats(present(c, u), st.get(c.id), u);
  }

  /** খতিয়ান: দোকান/wholesale বিক্রি ও টাকা, চলতি বাকি; খোলা invoice-গুলো (পুরনো থেকে শোধ ধরে) */
  @Perm('customers.view', 'customers.balance') @Get(':id/ledger')
  async ledger(@Param('id', ParseIntPipe) id: number) {
    const c = await this.ds.getRepository(Customer).findOne({ where: { id } });
    if (!c) throw new NotFoundException();
    const rows: any[] = await this.ds.query(
      `SELECT * FROM (
         SELECT 'sale' AS kind, o.id, o.code, o.date, o.total::float AS debit, 0::float AS credit, o.channel AS note, o."createdAt", o.id AS "orderId"
         FROM sales_order o WHERE o."customerId" = $1 AND o.channel <> 'online' AND o.status = 'completed'
         UNION ALL
         SELECT p.kind, p.id, p.code, p.date, CASE WHEN p.kind = 'refund' THEN p.amount ELSE 0 END::float, CASE WHEN p.kind = 'refund' THEN 0 ELSE p.amount END::float,
                a.name || COALESCE(' · ' || so.code, '') || COALESCE(' · ' || p.note, ''), p."createdAt", p."orderId"
         FROM customer_payment p JOIN account a ON a.id = p."accountId" LEFT JOIN sales_order so ON so.id = p."orderId"
         WHERE p."customerId" = $1 AND p."voidedAt" IS NULL AND (so.id IS NULL OR so.channel <> 'online')
       ) x ORDER BY date, "createdAt", (kind = 'sale') DESC, id`, [id]);
    let bal = 0;
    const out = rows.map((r) => { bal = Math.round((bal + r.debit - r.credit) * 100) / 100; return { ...r, balance: bal }; });
    // খোলা invoice: প্রথমে invoice-এর নিজের payment, বাকিটা পুরনো invoice থেকে শোধ
    const inv = rows.filter((r) => r.kind === 'sale').map((r) => ({ id: r.id, code: r.code, date: r.date, total: r.debit, paid: 0 }));
    let pool = 0;
    for (const r of rows) {
      if (r.kind === 'sale') continue;
      const amt = r.kind === 'refund' ? -r.debit : r.credit;
      const target = r.orderId ? inv.find((i) => i.id === r.orderId) : null;
      if (target) target.paid += amt; else pool += amt;
    }
    for (const i of inv) { const need = Math.max(i.total - i.paid, 0); const take = Math.min(need, Math.max(pool, 0)); i.paid += take; pool -= take; }
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
    const open = inv.filter((i) => i.total - i.paid > 0.005).map((i) => ({ ...i, due: Math.round((i.total - i.paid) * 100) / 100, age: Math.round((+new Date(today) - +new Date(i.date)) / 864e5) }));
    return { customer: { id: c.id, code: c.code, name: c.name, creditLimit: c.creditLimit }, rows: out.reverse(), due: bal, open };
  }

  @Perm('customers.create') @Post()
  async create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(schema, body);
    return this.ds.transaction(async (em) => {
      if (b.phone && (await em.findOne(Customer, { where: { phone: b.phone } }))) throw new ConflictException(tr('এই ফোন নম্বরে customer আগে থেকেই আছে', 'A customer with this phone number already exists'));
      let code: string;
      do code = await nextSimpleCode(em, 'C', 4); while (await em.findOne(Customer, { where: { code } }));
      const c = em.create(Customer, { code, name: b.name, phone: b.phone ?? null, district: b.district ?? null, address: b.address ?? null, blacklisted: b.blacklisted, notes: b.notes ?? null, creditLimit: can(u, 'sales.credit_override') ? b.creditLimit ?? null : null, ...(await refs(em, b)) });
      return present(await em.save(c), u);
    });
  }

  @Perm('customers.edit') @Put(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    return this.ds.transaction(async (em) => {
      const c = await em.findOne(Customer, { where: { id } });
      if (!c) throw new NotFoundException();
      const b = parse(schema, body);
      // যার ফোন দেখার অনুমতি নেই, সে লুকানো মান পাঠালে আগেরটাই থাকবে
      if (!can(u, 'customers.contact')) { b.phone = c.phone; b.address = c.address; }
      // বাকির সীমা শুধু Manager (credit_override) বদলাতে পারে
      if (!can(u, 'sales.credit_override')) b.creditLimit = c.creditLimit;
      if (b.phone && b.phone !== c.phone && (await em.findOne(Customer, { where: { phone: b.phone } }))) throw new ConflictException(tr('এই ফোন নম্বরে customer আগে থেকেই আছে', 'A customer with this phone number already exists'));
      Object.assign(c, { name: b.name, phone: b.phone ?? null, district: b.district ?? null, address: b.address ?? null, blacklisted: b.blacklisted, notes: b.notes ?? null, creditLimit: b.creditLimit ?? null, ...(await refs(em, b)) });
      return present(await em.save(c), u);
    });
  }

  @Perm('customers.delete') @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number) {
    const [{ n }] = await this.ds.query(`SELECT (SELECT COUNT(*) FROM sales_order WHERE "customerId" = $1) + (SELECT COUNT(*) FROM customer_payment WHERE "customerId" = $1) AS n`, [id]);
    if (Number(n) > 0) throw new ConflictException(tr('এই customer-এর অর্ডার বা লেনদেন আছে, মোছা যাবে না', 'This customer has orders or payments and cannot be deleted'));
    await this.ds.getRepository(Customer).delete(id);
    return { ok: true };
  }
}

async function refs(em: EntityManager, b: { sourceId?: number | null; customerTypeId?: number | null }) {
  const lk = async (id: number | null | undefined, type: string) => {
    if (!id) return null;
    const l = await em.findOne(Lookup, { where: { id, type } });
    if (!l) throw new BadRequestException(tr('তালিকার মান পাওয়া যায়নি', 'List value not found'));
    return l;
  };
  return { source: await lk(b.sourceId, 'order_source'), customerType: await lk(b.customerTypeId, 'customer_type') };
}
