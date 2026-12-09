import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import { assertWarehouse, AuthUser, can, CurrentUser, Perm } from '../../auth/decorators';
import { itemCounts, ListQuery, like, paginate } from '../../common/pagination';
import { nextDocCode } from '../../common/sequence';
import { parse, round2, round4, zs } from '../../common/validation';
import { Purchase, PurchaseItem, Supplier, SupplierPayment, Warehouse } from '../../entities';
import { StockService } from '../inventory/stock.service';
import { tr, ze } from '../../common/i18n';
import { activeAccount, defaultAccountId, postEntry } from '../../common/money';

const createSchema = z.object({
  supplierId: zs.id(['Supplier', 'Supplier']),
  warehouseId: zs.id(['গুদাম', 'Warehouse']),
  date: zs.pastDate(),
  supplierInvoiceNo: zs.optText(60),
  discount: zs.money(['Discount', 'Discount']).default(0),
  otherCost: zs.money(['অন্যান্য খরচ', 'Other cost']).default(0),
  note: zs.optText(1000),
  items: z.array(z.object({ variantId: zs.id(['পণ্য', 'Product']), quantity: zs.qty(), unitPrice: zs.money(['দাম', 'Price']) })).min(1, ze('কমপক্ষে একটা পণ্য দিন', 'Add at least one product')).max(200),
  /** এখনই কত দিলাম (ঐচ্ছিক) */
  payment: z.object({ amount: zs.money(['পরিশোধ', 'Payment']), accountId: zs.optId() }).optional(),
});

/** Discount ও অন্যান্য খরচ দাম অনুযায়ী ভাগ করে প্রতি ইউনিট আসল খরচ */
export function landedCosts(items: { quantity: number; unitPrice: number }[], discount: number, otherCost: number) {
  const subtotal = round2(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));
  const net = subtotal - discount + otherCost;
  return {
    subtotal, total: round2(net),
    lines: items.map((i) => {
      const lineTotal = round2(i.quantity * i.unitPrice);
      // subtotal ০ হলে (বিনামূল্যে পাওয়া) খরচ পরিমাণ অনুযায়ী ভাগ
      const share = subtotal > 0 ? lineTotal / subtotal : i.quantity / items.reduce((s, x) => s + x.quantity, 0);
      const landed = (lineTotal + share * (otherCost - discount)) / i.quantity;
      return { lineTotal, landedUnitCost: round4(Math.max(landed, 0)) };
    }),
  };
}

@Controller('purchases')
export class PurchasesController {
  constructor(private ds: DataSource, private stock: StockService) {}

  @Perm('purchases.view') @Get()
  async list(@Query() q: ListQuery, @CurrentUser() u: AuthUser) {
    const qb = this.ds.getRepository(Purchase).createQueryBuilder('pu')
      .leftJoinAndSelect('pu.supplier', 's').leftJoinAndSelect('pu.warehouse', 'w').leftJoinAndSelect('pu.createdBy', 'cb');
    if (u.warehouseIds) qb.andWhere('w.id IN (:...w)', { w: u.warehouseIds });
    if (q.supplierId) qb.andWhere('s.id = :s', { s: Number(q.supplierId) });
    if (q.warehouseId) qb.andWhere('w.id = :wid', { wid: Number(q.warehouseId) });
    if (q.status) qb.andWhere('pu.status = :st', { st: q.status });
    if (q.from) qb.andWhere('pu.date >= :from', { from: q.from });
    if (q.to) qb.andWhere('pu.date <= :to', { to: q.to });
    if (q.q) qb.andWhere('(pu.code ILIKE :q OR s.name ILIKE :q OR pu."supplierInvoiceNo" ILIKE :q)', { q: like(q.q) });
    const page = await paginate(qb, q, { date: 'pu.date', code: 'pu.code', supplier: 's.name', total: 'pu.total' }, 'date:desc');
    const ids = page.rows.map((p) => p.id);
    const paid = ids.length ? await this.ds.query(`SELECT "purchaseId", SUM(amount)::float AS paid FROM supplier_payment WHERE "purchaseId" = ANY($1) AND "voidedAt" IS NULL GROUP BY "purchaseId"`, [ids]) : [];
    const pm = new Map<number, number>(paid.map((r: any) => [r.purchaseId, r.paid]));
    const cm = await itemCounts(this.ds, 'purchase_item', 'purchaseId', ids);
    return { ...page, rows: page.rows.map((p) => ({ ...this.present(p, u, pm.get(p.id) ?? 0), itemCount: cm.get(p.id) ?? 0 })) };
  }

  @Perm('purchases.view') @Get(':id')
  async get(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    const p = await this.ds.getRepository(Purchase).findOne({ where: { id }, relations: { items: { variant: { product: true } } } });
    if (!p) throw new NotFoundException();
    if (u.warehouseIds && !u.warehouseIds.includes(p.warehouse.id)) throw new NotFoundException();
    const payments = await this.ds.getRepository(SupplierPayment).find({ where: { purchase: { id } }, order: { date: 'ASC', id: 'ASC' } });
    const paid = payments.filter((x) => !x.voidedAt).reduce((s, x) => s + x.amount, 0);
    const showCost = can(u, 'products.cost');
    return {
      ...this.present(p, u, paid),
      items: p.items.map((i) => ({
        id: i.id, quantity: i.quantity, unitPrice: i.unitPrice, lineTotal: i.lineTotal, ...(showCost ? { landedUnitCost: i.landedUnitCost } : {}),
        variant: { id: i.variant.id, sku: i.variant.sku, name: i.variant.name, productName: i.variant.product.name },
      })),
      payments: payments.map((x) => ({ id: x.id, code: x.code, date: x.date, amount: x.amount, account: x.account?.name ?? x.method?.label ?? null, voidedAt: x.voidedAt, voidReason: x.voidReason })),
    };
  }

  @Perm('purchases.create') @Post()
  async create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(createSchema, body);
    assertWarehouse(u, b.warehouseId);
    const ids = b.items.map((i) => i.variantId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException(tr('একই পণ্য দুবার দেওয়া হয়েছে; পরিমাণ এক লাইনে যোগ করুন', 'The same product appears twice; combine the quantities in one line'));
    const calc = landedCosts(b.items, b.discount, b.otherCost);
    if (calc.total < 0) throw new BadRequestException(tr('Discount মোট দামের বেশি হতে পারে না', 'Discount cannot exceed the total'));
    if (b.payment && b.payment.amount > 0 && !can(u, 'suppliers.pay')) throw new BadRequestException(tr('Supplier-কে payment দেওয়ার অনুমতি নেই', 'You do not have permission to pay suppliers'));
    if (b.payment && b.payment.amount > calc.total) throw new BadRequestException(tr('পরিশোধ মোট দামের বেশি হতে পারে না; বেশি দিলে আলাদা payment লিখুন', 'Payment cannot exceed the total; record any extra as a separate payment'));

    return this.ds.transaction(async (em) => {
      const supplier = await em.findOne(Supplier, { where: { id: b.supplierId, active: true } });
      if (!supplier) throw new BadRequestException(tr('Supplier পাওয়া যায়নি বা বন্ধ', 'Supplier not found or inactive'));
      const warehouse = await em.findOne(Warehouse, { where: { id: b.warehouseId, active: true } });
      if (!warehouse) throw new BadRequestException(tr('গুদাম পাওয়া যায়নি', 'Warehouse not found'));
      const p = em.create(Purchase, {
        code: await nextDocCode(em, 'PU', b.date), date: b.date, supplier, warehouse, supplierInvoiceNo: b.supplierInvoiceNo ?? null,
        subtotal: calc.subtotal, discount: b.discount, otherCost: b.otherCost, total: calc.total, status: 'received', note: b.note ?? null,
        createdBy: { id: u.id } as any,
        items: b.items.map((i, k) => em.create(PurchaseItem, { variant: { id: i.variantId } as any, quantity: i.quantity, unitPrice: i.unitPrice, lineTotal: calc.lines[k].lineTotal, landedUnitCost: calc.lines[k].landedUnitCost })),
      });
      await em.save(p);
      await this.stock.moveMany(em, b.items.map((i, k) => ({
        date: b.date, type: 'purchase' as const, variantId: i.variantId, warehouseId: warehouse.id, quantity: i.quantity,
        unitCost: calc.lines[k].landedUnitCost, refType: 'purchase', refId: p.id, refCode: p.code, userId: u.id,
      })));
      if (b.payment && b.payment.amount > 0) await createPayment(em, { supplierId: supplier.id, purchaseId: p.id, date: b.date, amount: b.payment.amount, accountId: b.payment.accountId ?? null, note: tr(`${p.code}-এর সাথে`, `With ${p.code}`), userId: u.id });
      return { id: p.id, code: p.code };
    });
  }

  /** বাতিল: মাল stock থেকে ফেরত যায়। এই কেনার payment থাকলে সেগুলো supplier-এর কাছে অগ্রিম হিসেবে থাকে */
  @Perm('purchases.cancel') @Post(':id/cancel')
  async cancel(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const { reason } = parse(z.object({ reason: zs.text(['বাতিলের কারণ', 'Reason for cancelling'], 500) }), body);
    return this.ds.transaction(async (em) => {
      await em.query(`SELECT id FROM purchase WHERE id = $1 FOR UPDATE`, [id]);
      const p = await em.findOne(Purchase, { where: { id }, relations: { items: { variant: true } } });
      if (!p) throw new NotFoundException();
      if (p.status !== 'received') throw new BadRequestException(tr('এই কেনা আগেই বাতিল', 'This purchase is already cancelled'));
      assertWarehouse(u, p.warehouse.id);
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      await this.stock.moveMany(em, p.items.map((i) => ({
        date: today, type: 'purchase_cancel' as const, variantId: i.variant.id, warehouseId: p.warehouse.id, quantity: -i.quantity,
        unitCost: i.landedUnitCost, refType: 'purchase', refId: p.id, refCode: p.code, note: `${tr('বাতিল', 'Cancelled')}: ${reason}`, userId: u.id,
      })), { allowNegative: can(u, 'stock.allow_negative') });
      await em.update(Purchase, id, { status: 'cancelled', cancelReason: reason });
      return { ok: true };
    });
  }

  private present(p: Purchase, u: AuthUser, paid: number) {
    return {
      id: p.id, code: p.code, date: p.date, status: p.status, supplierInvoiceNo: p.supplierInvoiceNo, note: p.note, cancelReason: p.cancelReason,
      subtotal: p.subtotal, discount: p.discount, otherCost: p.otherCost, total: p.total, paid: round2(paid), due: p.status === 'cancelled' ? 0 : round2(p.total - paid),
      supplier: { id: p.supplier.id, code: p.supplier.code, name: p.supplier.name }, warehouse: { id: p.warehouse.id, name: p.warehouse.name },
      createdBy: p.createdBy?.name ?? null, createdAt: p.createdAt,
    };
  }
}

export async function createPayment(em: EntityManager, d: { supplierId: number; purchaseId?: number | null; date: string; amount: number; accountId?: number | null; note?: string | null; userId: number }) {
  const account = await activeAccount(em, d.accountId ?? (await defaultAccountId(em)));
  const pay = em.create(SupplierPayment, {
    code: await nextDocCode(em, 'SP', d.date), date: d.date, supplier: { id: d.supplierId } as any, purchase: d.purchaseId ? ({ id: d.purchaseId } as any) : null,
    amount: d.amount, method: null, account, note: d.note ?? null, createdBy: { id: d.userId } as any,
  });
  await em.save(pay);
  const s = await em.findOne(Supplier, { where: { id: d.supplierId } });
  await postEntry(em, { date: d.date, accountId: account.id, kind: 'supplier_payment', amount: -d.amount, refType: 'supplier_payment', refId: pay.id, refCode: pay.code, note: s?.name ?? null, userId: d.userId });
  return pay;
}
