import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AuthUser, can, CurrentUser, Perm } from '../../auth/decorators';
import { ListQuery, like } from '../../common/pagination';
import { nextSimpleCode } from '../../common/sequence';
import { parse, round2, zs } from '../../common/validation';
import { Purchase, Supplier, SupplierPayment } from '../../entities';
import { createPayment } from './purchases.controller';
import { reverseEntries, todayDhaka } from '../../common/money';
import { tr, ze } from '../../common/i18n';

const supplierSchema = z.object({
  name: zs.text(['Supplier-এর নাম', 'Supplier name'], 120), company: zs.optText(120), phone: zs.optPhone(), address: zs.optText(500),
  items: zs.optText(500), openingDue: zs.money(['শুরুর বাকি', 'Opening due']).default(0), active: z.boolean().default(true), notes: zs.optText(2000),
});

/** বাকি = শুরুর বাকি + কেনা (বাতিল বাদে) − payment (বাতিল বাদে) */
const BALANCE_SQL = `
  SELECT s.id,
    COALESCE((SELECT SUM(total) FROM purchase WHERE "supplierId" = s.id AND status = 'received'), 0)::float AS "totalPurchased",
    COALESCE((SELECT SUM(amount) FROM supplier_payment WHERE "supplierId" = s.id AND "voidedAt" IS NULL), 0)::float AS "totalPaid",
    (SELECT MAX(date) FROM purchase WHERE "supplierId" = s.id AND status = 'received') AS "lastPurchase"
  FROM supplier s WHERE s.id = ANY($1)`;

@Controller('suppliers')
export class SuppliersController {
  constructor(private ds: DataSource) {}

  @Perm('suppliers.view') @Get()
  async list(@Query() q: ListQuery, @CurrentUser() u: AuthUser) {
    const page = Math.max(1, Number(q.page) || 1), pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 25));
    const qb = this.ds.getRepository(Supplier).createQueryBuilder('s');
    if (q.q) qb.andWhere('(s.name ILIKE :q OR s.code ILIKE :q OR s.phone ILIKE :q OR s.company ILIKE :q)', { q: like(q.q) });
    if (q.active === 'true' || q.active === 'false') qb.andWhere('s.active = :a', { a: q.active === 'true' });
    const showBal = can(u, 'suppliers.balance');
    // বাকি অনুযায়ী sort লাগলে সব হিসাব DB-তে
    if (q.sort?.startsWith('due') && showBal) {
      qb.addSelect(`s."openingDue" + COALESCE((SELECT SUM(total) FROM purchase WHERE "supplierId" = s.id AND status = 'received'), 0)
        - COALESCE((SELECT SUM(amount) FROM supplier_payment WHERE "supplierId" = s.id AND "voidedAt" IS NULL), 0)`, 'due_sort')
        .orderBy('due_sort', q.sort.endsWith('asc') ? 'ASC' : 'DESC');
    } else {
      const sorts: Record<string, string> = { code: 's.code', name: 's.name' };
      const [f, d] = String(q.sort || 'code:asc').split(':');
      qb.orderBy(sorts[f] ?? 's.code', d === 'desc' ? 'DESC' : 'ASC');
    }
    const [rows, total] = await qb.skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
    const bal = showBal && rows.length ? await this.ds.query(BALANCE_SQL, [rows.map((r) => r.id)]) : [];
    const bm = new Map(bal.map((b: any) => [b.id, b]));
    return {
      total, page, pageSize,
      rows: rows.map((s) => {
        const b: any = bm.get(s.id);
        const out: any = { ...s };
        if (!showBal) delete out.openingDue;
        else Object.assign(out, { totalPurchased: b.totalPurchased, totalPaid: b.totalPaid, lastPurchase: b.lastPurchase, due: round2(s.openingDue + b.totalPurchased - b.totalPaid) });
        return out;
      }),
    };
  }

  @Perm('suppliers.view') @Get(':id')
  async get(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    const s = await this.ds.getRepository(Supplier).findOne({ where: { id } });
    if (!s) throw new NotFoundException();
    if (!can(u, 'suppliers.balance')) { const { openingDue, ...rest } = s; return rest; }
    const [b] = await this.ds.query(BALANCE_SQL, [[id]]);
    return { ...s, ...b, due: round2(s.openingDue + b.totalPurchased - b.totalPaid) };
  }

  /** খতিয়ান: শুরুর বাকি, প্রতিটা কেনা ও payment, চলতি বাকি সহ */
  @Perm('suppliers.view', 'suppliers.balance') @Get(':id/ledger')
  async ledger(@Param('id', ParseIntPipe) id: number) {
    const s = await this.ds.getRepository(Supplier).findOne({ where: { id } });
    if (!s) throw new NotFoundException();
    const rows: any[] = await this.ds.query(
      `SELECT * FROM (
         SELECT 'purchase' AS kind, id, code, date, total::float AS debit, 0::float AS credit, status, NULL AS note, "createdAt" FROM purchase WHERE "supplierId" = $1 AND status = 'received'
         UNION ALL
         SELECT 'payment', p.id, p.code, p.date, 0, p.amount::float, CASE WHEN p."voidedAt" IS NULL THEN 'ok' ELSE 'void' END, COALESCE(a.name, '') || COALESCE(' · ' || p.note, ''), p."createdAt"
         FROM supplier_payment p LEFT JOIN account a ON a.id = p."accountId" WHERE p."supplierId" = $1 AND p."voidedAt" IS NULL
       ) x ORDER BY date, "createdAt", id`, [id]);
    let bal = s.openingDue;
    const out = [{ kind: 'opening', code: null, date: null, debit: s.openingDue, credit: 0, balance: bal, note: tr('শুরুর বাকি', 'Opening due') }];
    for (const r of rows) { bal = round2(bal + r.debit - r.credit); out.push({ ...r, balance: bal }); }
    return { supplier: { id: s.id, code: s.code, name: s.name }, rows: out, due: bal };
  }

  @Perm('suppliers.create') @Post()
  async create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(supplierSchema, body);
    if (b.openingDue && !can(u, 'suppliers.balance')) throw new BadRequestException(tr('শুরুর বাকি লেখার অনুমতি নেই', 'You do not have permission to set an opening due'));
    return this.ds.transaction(async (em) => {
      if (b.phone && (await em.findOne(Supplier, { where: { phone: b.phone } }))) throw new ConflictException(tr('এই ফোন নম্বরে supplier আগে থেকেই আছে', 'A supplier with this phone number already exists'));
      let code: string;
      do code = await nextSimpleCode(em, 'S'); while (await em.findOne(Supplier, { where: { code } }));
      return em.save(em.create(Supplier, { ...b, code }));
    });
  }

  @Perm('suppliers.edit') @Put(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(supplierSchema, body);
    const repo = this.ds.getRepository(Supplier);
    const s = await repo.findOne({ where: { id } });
    if (!s) throw new NotFoundException();
    if (!can(u, 'suppliers.balance')) b.openingDue = s.openingDue;
    if (b.phone && b.phone !== s.phone && (await repo.findOne({ where: { phone: b.phone } }))) throw new ConflictException(tr('এই ফোন নম্বরে supplier আগে থেকেই আছে', 'A supplier with this phone number already exists'));
    return repo.save(Object.assign(s, b));
  }

  @Perm('suppliers.delete') @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number) {
    const used = await this.ds.getRepository(Purchase).count({ where: { supplier: { id } } }) + await this.ds.getRepository(SupplierPayment).count({ where: { supplier: { id } } });
    if (used) throw new ConflictException(tr('এই supplier-এর কেনা বা payment আছে, মোছা যাবে না। বন্ধ (inactive) করুন।', 'This supplier has purchases or payments and cannot be deleted. Deactivate it instead.'));
    await this.ds.getRepository(Supplier).delete(id);
    return { ok: true };
  }
}

const paymentSchema = z.object({
  supplierId: zs.id(['Supplier', 'Supplier']), purchaseId: zs.optId(), date: zs.pastDate(), amount: zs.qty(['টাকা', 'Amount']), accountId: zs.id(['Account', 'Account']), note: zs.optText(1000),
});

@Controller('supplier-payments')
export class SupplierPaymentsController {
  constructor(private ds: DataSource) {}

  @Perm('suppliers.balance') @Get()
  async list(@Query() q: ListQuery) {
    const page = Math.max(1, Number(q.page) || 1), pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 25));
    const qb = this.ds.getRepository(SupplierPayment).createQueryBuilder('p').leftJoinAndSelect('p.supplier', 's').leftJoinAndSelect('p.account', 'acc')
      .leftJoinAndSelect('p.purchase', 'pu').leftJoinAndSelect('p.createdBy', 'cb');
    if (q.supplierId) qb.andWhere('s.id = :s', { s: Number(q.supplierId) });
    if (q.from) qb.andWhere('p.date >= :from', { from: q.from });
    if (q.to) qb.andWhere('p.date <= :to', { to: q.to });
    if (q.q) qb.andWhere('(p.code ILIKE :q OR s.name ILIKE :q)', { q: like(q.q) });
    qb.orderBy('p.date', q.sort === 'date:asc' ? 'ASC' : 'DESC').addOrderBy('p.id', 'DESC');
    const [rows, total] = await qb.skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
    return {
      total, page, pageSize,
      rows: rows.map((p) => ({
        id: p.id, code: p.code, date: p.date, amount: p.amount, note: p.note, voidedAt: p.voidedAt, voidReason: p.voidReason, createdAt: p.createdAt,
        account: p.account?.name ?? null, supplier: { id: p.supplier.id, code: p.supplier.code, name: p.supplier.name },
        purchase: p.purchase ? { id: p.purchase.id, code: p.purchase.code } : null, createdBy: p.createdBy?.name ?? null,
      })),
    };
  }

  @Perm('suppliers.pay') @Post()
  async create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(paymentSchema, body);
    return this.ds.transaction(async (em) => {
      const s = await em.findOne(Supplier, { where: { id: b.supplierId } });
      if (!s) throw new BadRequestException(tr('Supplier পাওয়া যায়নি', 'Supplier not found'));
      if (b.purchaseId) {
        const p = await em.findOne(Purchase, { where: { id: b.purchaseId, supplier: { id: s.id } } });
        if (!p) throw new BadRequestException(tr('এই supplier-এর এই কেনা পাওয়া যায়নি', 'This purchase does not belong to this supplier'));
        if (p.status !== 'received') throw new BadRequestException(tr('বাতিল কেনায় payment দেওয়া যায় না', 'Cannot pay against a cancelled purchase'));
      }
      const pay = await createPayment(em, { ...b, userId: u.id });
      return { id: pay.id, code: pay.code };
    });
  }

  /** মোছা নয় — বাতিল (কারণসহ), যাতে হিসাব মেলানো যায় */
  @Perm('suppliers.pay') @Post(':id/void')
  async void(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const { reason } = parse(z.object({ reason: zs.text(['বাতিলের কারণ', 'Reason for cancelling'], 500) }), body);
    return this.ds.transaction(async (em) => {
      await em.query(`SELECT id FROM supplier_payment WHERE id = $1 FOR UPDATE`, [id]);
      const p = await em.findOne(SupplierPayment, { where: { id } });
      if (!p) throw new NotFoundException();
      if (p.voidedAt) throw new BadRequestException(tr('আগেই বাতিল', 'Already voided'));
      await em.update(SupplierPayment, id, { voidedAt: new Date(), voidReason: reason });
      await reverseEntries(em, 'supplier_payment', id, todayDhaka(), `${tr('বাতিল', 'Voided')}: ${reason}`, u.id);
      return { ok: true };
    });
  }
}
