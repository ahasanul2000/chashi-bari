import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AnyPerm, AuthUser, can, CurrentUser, Perm } from '../../auth/decorators';
import { tr, ze } from '../../common/i18n';
import { ListQuery, like, paginate } from '../../common/pagination';
import { normalizePhone, parse, round2, zs } from '../../common/validation';
import { CustomerPayment, OrderEvent, SalesOrder } from '../../entities';
import { courierNet, keptValue } from './order-math';
import { OrdersService } from './orders.service';

const customerSchema = z.object({
  name: zs.optText(120), phone: zs.optPhone(), address: zs.optText(1000), district: zs.optText(60),
}).nullable().optional();
const lineSchema = z.object({ variantId: zs.id(['পণ্য', 'Product']), quantity: zs.qty(), unitPrice: zs.money(['দাম', 'Price']) });
const paymentSchema = z.object({ accountId: zs.id(['Account', 'Account']), amount: zs.money(['টাকা', 'Amount']) });
const baseSchema = z.object({
  date: zs.pastDate(),
  warehouseId: zs.id(['গুদাম', 'Warehouse']),
  customerId: zs.optId(),
  customer: customerSchema,
  sourceId: zs.optId(),
  zoneId: zs.optId(),
  items: z.array(lineSchema).min(1, ze('কমপক্ষে একটা পণ্য দিন', 'Add at least one product')).max(200),
  deliveryCharge: zs.money(['Delivery charge', 'Delivery charge']).default(0),
  discount: zs.money(['Discount', 'Discount']).default(0),
  note: zs.optText(1000),
});
const createSchema = baseSchema.extend({
  channel: z.enum(['online', 'pos', 'wholesale'], ze('বিক্রির ধরন বাছুন', 'Select the sale type')),
  confirm: z.boolean().optional(),
  payments: z.array(paymentSchema).max(5).optional(),
});
const reasonSchema = z.object({ reason: zs.text(['কারণ', 'Reason'], 500) });
const optMoney = (m: [string, string]) => zs.optMoney(m);

@Controller('orders')
export class OrdersController {
  constructor(private ds: DataSource, private svc: OrdersService) {}

  @AnyPerm('orders.view', 'pos.sell', 'wholesale.sell') @Get()
  async list(@Query() q: ListQuery, @CurrentUser() u: AuthUser) {
    const qb = this.ds.getRepository(SalesOrder).createQueryBuilder('o')
      .leftJoinAndSelect('o.customer', 'c').leftJoinAndSelect('o.warehouse', 'w').leftJoinAndSelect('o.courier', 'cr')
      .leftJoinAndSelect('o.source', 'src').leftJoinAndSelect('o.createdBy', 'cb');
    this.scope(qb, u);
    if (q.channel) qb.andWhere('o.channel IN (:...ch)', { ch: q.channel.split(',') });
    if (q.status) qb.andWhere('o.status IN (:...st)', { st: q.status.split(',') });
    if (q.warehouseId) qb.andWhere('w.id = :wid', { wid: Number(q.warehouseId) });
    if (q.courierId) qb.andWhere('cr.id = :cid', { cid: Number(q.courierId) });
    if (q.sourceId) qb.andWhere('src.id = :sid', { sid: Number(q.sourceId) });
    if (q.customerId) qb.andWhere('c.id = :cus', { cus: Number(q.customerId) });
    if (q.from) qb.andWhere('o.date >= :from', { from: q.from });
    if (q.to) qb.andWhere('o.date <= :to', { to: q.to });
    if (q.returnPending === '1') qb.andWhere(`o.status IN ('returned', 'partial') AND o."returnReceivedAt" IS NULL`);
    if (q.courierAlert === '1') qb.andWhere(`o."courierAlert" IS NOT NULL`);
    if (q.q) {
      const digits = normalizePhone(q.q);
      qb.andWhere(`(o.code ILIKE :q OR o."customerName" ILIKE :q OR o."trackingCode" ILIKE :q ${digits.length >= 4 ? 'OR o."customerPhone" LIKE :ph' : ''})`, { q: like(q.q), ph: `%${digits}%` });
    }
    const page = await paginate(qb, q, { date: 'o.date', code: 'o.code', total: 'o.total', customer: 'o.customerName', status: 'o.status', updatedAt: 'o.updatedAt' }, 'date:desc');
    const ids = page.rows.map((o) => o.id);
    const paid = ids.length ? await this.ds.query(
      `SELECT "orderId", SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END)::float AS paid FROM customer_payment WHERE "orderId" = ANY($1) AND "voidedAt" IS NULL GROUP BY "orderId"`, [ids]) : [];
    const pm = new Map<number, number>(paid.map((r: any) => [r.orderId, r.paid]));
    const cnt = ids.length ? await this.ds.query(`SELECT "orderId", COUNT(*)::int AS n, SUM(quantity)::float AS q FROM sales_order_item WHERE "orderId" = ANY($1) GROUP BY "orderId"`, [ids]) : [];
    const cm = new Map<number, any>(cnt.map((r: any) => [r.orderId, r]));
    return { ...page, rows: page.rows.map((o) => ({ ...this.summary(o, pm.get(o.id) ?? 0), itemCount: cm.get(o.id)?.n ?? 0 })) };
  }

  /** Tab-এর জন্য অবস্থা অনুযায়ী সংখ্যা */
  @AnyPerm('orders.view', 'pos.sell', 'wholesale.sell') @Get('counts')
  async counts(@Query('channel') channel: string | undefined, @CurrentUser() u: AuthUser) {
    const rows = await this.ds.query(
      `SELECT status, COUNT(*)::int AS n FROM sales_order WHERE ($1::text[] IS NULL OR channel = ANY($1::text[])) AND ($2::int[] IS NULL OR "warehouseId" = ANY($2::int[])) GROUP BY status`,
      [channel ? channel.split(',') : null, u.warehouseIds]);
    const [rp] = await this.ds.query(
      `SELECT COUNT(*)::int AS n FROM sales_order WHERE status IN ('returned', 'partial') AND "returnReceivedAt" IS NULL AND ($1::int[] IS NULL OR "warehouseId" = ANY($1::int[]))`, [u.warehouseIds]);
    const [ca] = await this.ds.query(
      `SELECT COUNT(*)::int AS n FROM sales_order WHERE "courierAlert" IS NOT NULL AND ($1::int[] IS NULL OR "warehouseId" = ANY($1::int[])) AND ($2::text[] IS NULL OR channel = ANY($2::text[]))`,
      [u.warehouseIds, channel ? channel.split(',') : null]);
    return { ...Object.fromEntries(rows.map((r: any) => [r.status, r.n])), returnPending: rp.n, courierAlert: ca.n };
  }

  @AnyPerm('orders.view', 'pos.sell', 'wholesale.sell') @Get(':id')
  async get(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    const o = await this.svc.load(this.ds.manager, id, u);
    const paid = await this.svc.netPaid(this.ds.manager, id);
    const events = await this.ds.getRepository(OrderEvent).find({ where: { order: { id } }, order: { createdAt: 'ASC', id: 'ASC' } });
    const payments = await this.ds.getRepository(CustomerPayment).find({ where: { order: { id } }, order: { createdAt: 'ASC' } });
    const [settled] = await this.ds.query(
      `SELECT p.id, p.code, p.date FROM courier_payout_item i JOIN courier_payout p ON p.id = i."payoutId" WHERE i."orderId" = $1 AND p."voidedAt" IS NULL LIMIT 1`, [id]);
    const showCost = can(u, 'products.cost');
    const cogs = round2(o.items.reduce((s, i) => s + (i.quantity - i.returnedQty) * (i.unitCost ?? 0), 0));
    const damagedCost = round2(o.items.reduce((s, i) => s + i.damagedQty * (i.unitCost ?? 0), 0));
    const closed = ['delivered', 'partial', 'returned', 'completed'].includes(o.status);
    // লাভ: বিক্রি − ক্রয় মূল্য − courier/COD/return charge − packaging − নষ্ট ফেরত মাল
    const profit = closed ? round2((o.finalTotal ?? 0) - cogs - o.courierCharge - o.codCharge - o.returnCharge - o.packagingCost - damagedCost) : null;
    return {
      ...this.summary(o, paid),
      items: o.items.map((i) => ({
        id: i.id, quantity: i.quantity, unitPrice: i.unitPrice, lineTotal: i.lineTotal, returnedQty: i.returnedQty, damagedQty: i.damagedQty,
        ...(showCost ? { unitCost: i.unitCost } : {}),
        variant: { id: i.variant.id, sku: i.variant.sku, name: i.variant.name, productName: i.variant.product.name, weightGrams: i.variant.weightGrams, sellPrice: i.variant.sellPrice, wholesalePrice: i.variant.wholesalePrice },
      })),
      keptValue: keptValue(o.items),
      ...(showCost ? { cogs: closed ? cogs : null, profit, damagedCost } : {}),
      events: events.map((e) => ({ id: e.id, from: e.fromStatus, to: e.toStatus, note: e.note, user: e.user?.name ?? null, at: e.createdAt })),
      payments: payments.map((p) => ({ id: p.id, code: p.code, date: p.date, kind: p.kind, amount: p.amount, account: p.account.name, note: p.note, voidedAt: p.voidedAt, voidReason: p.voidReason })),
      payout: settled ?? null,
    };
  }

  @AnyPerm('orders.create', 'pos.sell', 'wholesale.sell') @Post()
  create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(createSchema, body);
    return this.ds.transaction((em) => this.svc.create(em, b, u));
  }

  @Perm('orders.edit') @Put(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(baseSchema, body);
    return this.ds.transaction((em) => this.svc.update(em, id, b, u));
  }

  @Perm('orders.process') @Post(':id/confirm')
  confirm(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.ds.transaction((em) => this.svc.confirm(em, id, u));
  }

  @Perm('orders.process') @Post(':id/pack')
  pack(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({ packagingCost: optMoney(['Packaging খরচ', 'Packaging cost']) }), body ?? {});
    return this.ds.transaction((em) => this.svc.pack(em, id, b, u));
  }

  @Perm('orders.process') @Post(':id/ship')
  ship(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(shipSchema, body);
    return this.ds.transaction((em) => this.svc.ship(em, id, b, u));
  }

  @Perm('orders.process') @Post(':id/deliver')
  deliver(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({
      date: zs.pastDate(), codCollected: optMoney(['আদায়', 'Collected']), courierCharge: optMoney(['Courier charge', 'Courier charge']),
      codCharge: optMoney(['COD charge', 'COD charge']), returnCharge: optMoney(['Return charge', 'Return charge']), note: zs.optText(500),
      returns: z.array(z.object({ itemId: zs.id(['লাইন', 'Line']), quantity: z.coerce.number().min(0) })).optional(),
    }), body);
    return this.ds.transaction((em) => this.svc.deliver(em, id, b, u));
  }

  @Perm('orders.process') @Post(':id/return')
  markReturned(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({ date: zs.pastDate(), courierCharge: optMoney(['Courier charge', 'Courier charge']), returnCharge: optMoney(['Return charge', 'Return charge']), note: zs.optText(500) }), body);
    return this.ds.transaction((em) => this.svc.markReturned(em, id, b, u));
  }

  @Perm('orders.process') @Post(':id/receive-return')
  receiveReturn(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({
      warehouseId: zs.optId(), note: zs.optText(500),
      lines: z.array(z.object({ itemId: zs.id(['লাইন', 'Line']), good: z.coerce.number().min(0), damaged: z.coerce.number().min(0) })).default([]),
    }), body);
    return this.ds.transaction((em) => this.svc.receiveReturn(em, id, b, u));
  }

  @Perm('orders.cancel') @Post(':id/cancel')
  cancel(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(reasonSchema.extend({ refund: paymentSchema.nullable().optional() }), body);
    return this.ds.transaction((em) => this.svc.cancel(em, id, b, u));
  }

  @Perm('customers.pay') @Post(':id/payments')
  payment(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({ date: zs.pastDate(), accountId: zs.id(['Account', 'Account']), amount: zs.qty(['টাকা', 'Amount']), kind: z.enum(['receive', 'refund']).default('receive'), note: zs.optText(500) }), body);
    return this.ds.transaction((em) => this.svc.orderPayment(em, id, b, u));
  }

  @Perm('orders.process') @Post(':id/courier-alert/clear')
  clearAlert(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({ note: zs.optText(500) }), body ?? {});
    return this.ds.transaction((em) => this.svc.clearCourierAlert(em, id, b.note ?? null, u));
  }

  /** একসাথে অনেক অর্ডার: confirm / pack / ship। প্রতিটা আলাদা transaction, একটার ভুলে বাকিগুলো আটকায় না */
  @Perm('orders.process') @Post('bulk')
  async bulk(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({
      ids: z.array(z.coerce.number().int().positive()).min(1).max(200),
      action: z.enum(['confirm', 'pack', 'ship']),
      courierId: zs.optId(),
    }), body);
    if (b.action === 'ship' && !b.courierId) throw new BadRequestException({ message: tr('Courier বাছুন', 'Select a courier'), field: 'courierId' });
    const results: { id: number; ok: boolean; code?: string; error?: string }[] = [];
    for (const id of b.ids) {
      try {
        await this.ds.transaction(async (em) => {
          if (b.action === 'confirm') await this.svc.confirm(em, id, u);
          else if (b.action === 'pack') await this.svc.pack(em, id, {}, u);
          else await this.svc.ship(em, id, { courierId: b.courierId! }, u);
        });
        results.push({ id, ok: true });
      } catch (e: any) {
        const r = e?.response;
        results.push({ id, ok: false, error: typeof r === 'object' ? r.message : e?.message ?? String(e) });
      }
    }
    const codes = await this.ds.query(`SELECT id, code FROM sales_order WHERE id = ANY($1)`, [b.ids]);
    const cm = new Map<number, string>(codes.map((r: any) => [r.id, r.code]));
    return { done: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results: results.map((r) => ({ ...r, code: cm.get(r.id) })) };
  }

  private scope(qb: any, u: AuthUser) {
    if (u.warehouseIds) qb.andWhere('w.id IN (:...uw)', { uw: u.warehouseIds });
    // শুধু POS অনুমতি থাকলে শুধু দোকানের বিক্রি দেখবে
    const ch = [can(u, 'orders.view') && 'online', can(u, 'orders.view') || can(u, 'pos.sell') ? 'pos' : null, can(u, 'orders.view') || can(u, 'wholesale.sell') ? 'wholesale' : null].filter(Boolean);
    qb.andWhere('o.channel IN (:...vch)', { vch: ch.length ? ch : ['none'] });
  }

  private summary(o: SalesOrder, paid: number) {
    const bill = o.finalTotal ?? o.total;
    const due = ['cancelled', 'returned'].includes(o.status) ? 0
      : o.channel === 'online' ? (['delivered', 'partial'].includes(o.status) ? 0 : round2(o.total - paid))
      : round2(bill - paid);
    return {
      id: o.id, code: o.code, channel: o.channel, status: o.status, date: o.date, saleDate: o.saleDate,
      customer: o.customer ? { id: o.customer.id, code: o.customer.code, name: o.customer.name, blacklisted: o.customer.blacklisted } : null,
      customerName: o.customerName, customerPhone: o.customerPhone, address: o.address, district: o.district,
      source: o.source ? { id: o.source.id, label: o.source.label } : null,
      warehouse: { id: o.warehouse.id, name: o.warehouse.name }, zone: o.zone ? { id: o.zone.id, name: o.zone.name } : null,
      subtotal: o.subtotal, deliveryCharge: o.deliveryCharge, discount: o.discount, total: o.total, finalTotal: o.finalTotal,
      paid: round2(paid), due: Math.max(due, 0),
      courier: o.courier ? { id: o.courier.id, name: o.courier.name, provider: o.courier.provider } : null, trackingCode: o.trackingCode,
      consignmentId: o.consignmentId, courierStatus: o.courierStatus, courierMessage: o.courierMessage, courierStatusAt: o.courierStatusAt,
      courierAlert: o.courierAlert, courierMeta: o.courierMeta,
      codAmount: o.codAmount, codCollected: o.codCollected, courierCharge: o.courierCharge, codCharge: o.codCharge, returnCharge: o.returnCharge,
      packagingCost: o.packagingCost, courierNet: courierNet(o), returnReceivedAt: o.returnReceivedAt,
      shippedAt: o.shippedAt, closedAt: o.closedAt, note: o.note, cancelReason: o.cancelReason,
      createdBy: o.createdBy?.name ?? null, createdAt: o.createdAt, updatedAt: o.updatedAt,
    };
  }
}

const shipSchema = z.object({
  courierId: zs.id(['Courier', 'Courier']), trackingCode: zs.optText(60),
  courierCharge: zs.optMoney(['Courier charge', 'Courier charge']), packagingCost: zs.optMoney(['Packaging খরচ', 'Packaging cost']),
});
