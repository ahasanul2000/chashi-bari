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
    return { ...page, rows: page.rows.map((c) => present(c, u)) };
  }

  /** ফোন নম্বর দিয়ে খোঁজা (অর্ডার নেওয়ার সময় পুরনো customer চলে আসবে) */
  @Perm('customers.view') @Get('by-phone/:phone')
  async byPhone(@Param('phone') phone: string, @CurrentUser() u: AuthUser) {
    const c = await this.ds.getRepository(Customer).findOne({ where: { phone: normalizePhone(phone) } });
    return c ? present(c, u) : null;
  }

  @Perm('customers.view') @Get(':id')
  async get(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    const c = await this.ds.getRepository(Customer).findOne({ where: { id } });
    if (!c) throw new NotFoundException();
    return present(c, u);
  }

  @Perm('customers.create') @Post()
  async create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(schema, body);
    return this.ds.transaction(async (em) => {
      if (b.phone && (await em.findOne(Customer, { where: { phone: b.phone } }))) throw new ConflictException(tr('এই ফোন নম্বরে customer আগে থেকেই আছে', 'A customer with this phone number already exists'));
      let code: string;
      do code = await nextSimpleCode(em, 'C', 4); while (await em.findOne(Customer, { where: { code } }));
      const c = em.create(Customer, { code, name: b.name, phone: b.phone ?? null, district: b.district ?? null, address: b.address ?? null, blacklisted: b.blacklisted, notes: b.notes ?? null, ...(await refs(em, b)) });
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
      if (b.phone && b.phone !== c.phone && (await em.findOne(Customer, { where: { phone: b.phone } }))) throw new ConflictException(tr('এই ফোন নম্বরে customer আগে থেকেই আছে', 'A customer with this phone number already exists'));
      Object.assign(c, { name: b.name, phone: b.phone ?? null, district: b.district ?? null, address: b.address ?? null, blacklisted: b.blacklisted, notes: b.notes ?? null, ...(await refs(em, b)) });
      return present(await em.save(c), u);
    });
  }

  @Perm('customers.delete') @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number) {
    // Phase 3: অর্ডার থাকলে মোছা আটকাবে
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
