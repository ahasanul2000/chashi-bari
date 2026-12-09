import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { assertWarehouse, AuthUser, can } from '../../auth/decorators';
import { tr } from '../../common/i18n';
import { activeAccount, postEntry, reverseEntries, todayDhaka } from '../../common/money';
import { nextDocCode, nextSimpleCode } from '../../common/sequence';
import { round2, round3 } from '../../common/validation';
import {
  CourierAccount, Customer, CustomerPayment, DeliveryZone, Lookup, OrderChannel, OrderEvent, OrderStatus, ProductVariant, SalesOrder, SalesOrderItem, Warehouse,
} from '../../entities';
import { StockService } from '../inventory/stock.service';
import { SmsService } from '../sms/sms.service';
import { keptValue, orderTotals } from './order-math';

export const CODE_PREFIX: Record<OrderChannel, string> = { online: 'CB', pos: 'PS', wholesale: 'WH' };
/** Ship-এর আগের অবস্থা: পণ্য ও দাম বদলানো যায় */
export const EDITABLE: OrderStatus[] = ['pending', 'confirmed', 'packed'];
/** এই অবস্থায় মাল আটকানো থাকে */
const RESERVED: OrderStatus[] = ['confirmed', 'packed'];

export interface CustomerInput { name?: string | null; phone?: string | null; address?: string | null; district?: string | null }
export interface LineInput { variantId: number; quantity: number; unitPrice: number }
export interface PaymentInput { accountId: number; amount: number }

export interface OrderInput {
  channel: OrderChannel;
  date: string;
  warehouseId: number;
  customerId?: number | null;
  customer?: CustomerInput | null;
  sourceId?: number | null;
  zoneId?: number | null;
  items: LineInput[];
  deliveryCharge: number;
  discount: number;
  note?: string | null;
  /** online: সাথে সাথে confirm (stock আটকানো) */
  confirm?: boolean;
  payments?: PaymentInput[];
}

const statusName: Record<string, [string, string]> = {
  pending: ['Pending', 'Pending'], confirmed: ['Confirmed', 'Confirmed'], packed: ['Packed', 'Packed'], shipped: ['Shipped', 'Shipped'],
  delivered: ['Delivered', 'Delivered'], partial: ['আংশিক delivered', 'Partly delivered'], returned: ['Returned', 'Returned'],
  cancelled: ['বাতিল', 'Cancelled'], completed: ['সম্পন্ন', 'Completed'],
};
const sn = (s: string) => tr(...(statusName[s] ?? [s, s]));

@Injectable()
export class OrdersService {
  constructor(private stock: StockService, private sms: SmsService) {}

  // ───────── সাহায্যকারী ─────────

  /** order row lock করে পুরোটা পড়া */
  async load(em: EntityManager, id: number, u?: AuthUser) {
    await em.query(`SELECT id FROM sales_order WHERE id = $1 FOR UPDATE`, [id]);
    const o = await em.findOne(SalesOrder, { where: { id }, relations: { items: { variant: { product: true } } }, order: { items: { id: 'ASC' } } });
    if (!o) throw new NotFoundException(tr('অর্ডার পাওয়া যায়নি', 'Order not found'));
    if (u?.warehouseIds && !u.warehouseIds.includes(o.warehouse.id)) throw new NotFoundException(tr('অর্ডার পাওয়া যায়নি', 'Order not found'));
    return o;
  }

  async event(em: EntityManager, orderId: number, from: string | null, to: string, userId: number | null, note?: string | null) {
    await em.save(em.create(OrderEvent, { order: { id: orderId } as any, fromStatus: from, toStatus: to, note: note ?? null, user: userId ? ({ id: userId } as any) : null }));
    // customer-কে SMS (চালু থাকলে): transaction-এর ভেতরে সারিতে রাখা, commit হলে পরে পাঠানো হয়
    if (from !== to) await this.sms.queueForStatus(em, orderId, to);
  }

  private expect(o: SalesOrder, allowed: OrderStatus[], channel?: OrderChannel) {
    if (channel && o.channel !== channel) throw new BadRequestException(tr('এই ধরনের অর্ডারে এটা চলে না', 'Not allowed for this kind of order'));
    if (!allowed.includes(o.status)) throw new BadRequestException(tr(`অর্ডারটা এখন "${sn(o.status)}" — এটা করা যাবে না`, `The order is "${sn(o.status)}" — this action is not allowed`));
  }

  /** অর্ডারে নিট কত টাকা পাওয়া গেছে (নেওয়া − ফেরত) */
  async netPaid(em: EntityManager, orderId: number) {
    const [r] = await em.query(
      `SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END), 0)::float AS paid FROM customer_payment WHERE "orderId" = $1 AND "voidedAt" IS NULL`, [orderId]);
    return round2(r.paid);
  }

  /** Customer-এর বর্তমান বাকি (দোকান/wholesale বিক্রি − পাওয়া টাকা)। online অর্ডার courier-এর মাধ্যমে, তাই বাদ */
  async customerDue(em: EntityManager, customerId: number) {
    const [r] = await em.query(
      `SELECT (SELECT COALESCE(SUM(total), 0) FROM sales_order WHERE "customerId" = $1 AND channel <> 'online' AND status = 'completed')
            - (SELECT COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0) FROM customer_payment p
               LEFT JOIN sales_order o ON o.id = p."orderId"
               WHERE p."customerId" = $1 AND p."voidedAt" IS NULL AND (o.id IS NULL OR o.channel <> 'online')) AS due`, [customerId]);
    return round2(Number(r.due));
  }

  /** ফোন দিয়ে customer খোঁজা, না থাকলে নতুন; ঠিকানা বদলালে customer-এও হালনাগাদ */
  async resolveCustomer(em: EntityManager, b: { customerId?: number | null; customer?: CustomerInput | null; sourceId?: number | null }, required: boolean) {
    let c: Customer | null = null;
    if (b.customerId) {
      c = await em.findOne(Customer, { where: { id: b.customerId } });
      if (!c) throw new BadRequestException(tr('Customer পাওয়া যায়নি', 'Customer not found'));
    } else if (b.customer?.phone) {
      c = await em.findOne(Customer, { where: { phone: b.customer.phone } });
      if (!c) {
        if (!b.customer.name) throw new BadRequestException(tr('নতুন customer-এর নাম দিন', 'Enter the new customer’s name'));
        let code: string;
        do code = await nextSimpleCode(em, 'C', 4); while (await em.findOne(Customer, { where: { code } }));
        c = await em.save(em.create(Customer, {
          code, name: b.customer.name, phone: b.customer.phone, address: b.customer.address ?? null, district: b.customer.district ?? null,
          source: b.sourceId ? ({ id: b.sourceId } as any) : null,
        }));
      }
    }
    if (c && b.customer) {
      const patch: Partial<Customer> = {};
      if (b.customer.address && b.customer.address !== c.address) patch.address = b.customer.address;
      if (b.customer.district && b.customer.district !== c.district) patch.district = b.customer.district;
      if (Object.keys(patch).length) { await em.update(Customer, c.id, patch); Object.assign(c, patch); }
    }
    if (required && !c) throw new BadRequestException(tr('Customer বাছুন বা ফোন নম্বর দিন', 'Select a customer or enter a phone number'));
    return c;
  }

  /** পণ্যের লাইন যাচাই: চালু variant, একই পণ্য দুবার নয় */
  private async checkLines(em: EntityManager, items: LineInput[], u: AuthUser) {
    const ids = items.map((i) => i.variantId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException(tr('একই পণ্য দুবার দেওয়া হয়েছে; পরিমাণ এক লাইনে যোগ করুন', 'The same product appears twice; combine the quantities in one line'));
    const vs = await em.find(ProductVariant, { where: ids.map((id) => ({ id })), relations: { product: true } });
    const map = new Map(vs.map((v) => [v.id, v]));
    for (const i of items) {
      const v = map.get(i.variantId);
      if (!v || !v.active || !v.product.active) throw new BadRequestException(tr('একটা পণ্য পাওয়া যায়নি বা বন্ধ', 'A product was not found or is inactive'));
      // দাম বদলানোর অনুমতি না থাকলে খুচরা বা wholesale দামের নিচে নয়
      if (!can(u, 'sales.discount')) {
        const floor = Math.min(v.sellPrice, v.wholesalePrice ?? v.sellPrice);
        if (i.unitPrice < floor) throw new ForbiddenException(tr(`${v.product.name} ${v.name}: দাম কমানোর অনুমতি নেই`, `${v.product.name} ${v.name}: you are not allowed to lower the price`));
      }
    }
    return map;
  }

  private async refs(em: EntityManager, b: { warehouseId: number; sourceId?: number | null; zoneId?: number | null }) {
    const warehouse = await em.findOne(Warehouse, { where: { id: b.warehouseId, active: true } });
    if (!warehouse) throw new BadRequestException(tr('গুদাম পাওয়া যায়নি', 'Warehouse not found'));
    const source = b.sourceId ? await em.findOne(Lookup, { where: { id: b.sourceId, type: 'order_source' } }) : null;
    if (b.sourceId && !source) throw new BadRequestException(tr('অর্ডারের উৎস পাওয়া যায়নি', 'Order source not found'));
    const zone = b.zoneId ? await em.findOne(DeliveryZone, { where: { id: b.zoneId } }) : null;
    if (b.zoneId && !zone) throw new BadRequestException(tr('Delivery এলাকা পাওয়া যায়নি', 'Delivery zone not found'));
    return { warehouse, source, zone };
  }

  /** টাকা নেওয়া বা ফেরত: customer_payment + account ledger */
  async pay(em: EntityManager, d: { date: string; accountId: number; amount: number; kind: 'receive' | 'refund'; customerId?: number | null; orderId?: number | null; orderCode?: string | null; note?: string | null; userId: number }) {
    const account = await activeAccount(em, d.accountId);
    const p = await em.save(em.create(CustomerPayment, {
      code: await nextDocCode(em, 'CP', d.date), date: d.date, kind: d.kind, amount: round2(d.amount), account,
      customer: d.customerId ? ({ id: d.customerId } as any) : null, order: d.orderId ? ({ id: d.orderId } as any) : null,
      note: d.note ?? null, createdBy: { id: d.userId } as any,
    }));
    await postEntry(em, {
      date: d.date, accountId: account.id, kind: d.kind === 'refund' ? 'customer_refund' : 'customer_payment', amount: d.kind === 'refund' ? -d.amount : d.amount,
      refType: 'customer_payment', refId: p.id, refCode: p.code, note: d.orderCode ?? d.note ?? null, userId: d.userId,
    });
    return p;
  }

  /** মাল বের করা (বিক্রি): গড় ক্রয় মূল্য লাইনে snapshot */
  private async shipStock(em: EntityManager, o: SalesOrder, date: string, u: AuthUser) {
    const res = await this.stock.moveMany(em, o.items.map((i) => ({
      date, type: 'sale' as const, variantId: i.variant.id, warehouseId: o.warehouse.id, quantity: -i.quantity,
      refType: 'order', refId: o.id, refCode: o.code, userId: u.id,
    })), { allowNegative: can(u, 'stock.allow_negative') });
    for (const [k, i] of o.items.entries()) { i.unitCost = res[k].unitCost; await em.update(SalesOrderItem, i.id, { unitCost: i.unitCost }); }
  }

  private reserveLines(o: SalesOrder, sign: 1 | -1) {
    return o.items.map((i) => ({ variantId: i.variant.id, warehouseId: o.warehouse.id, quantity: sign * i.quantity }));
  }

  // ───────── তৈরি ─────────

  async create(em: EntityManager, b: OrderInput, u: AuthUser) {
    const need = b.channel === 'online' ? 'orders.create' : b.channel === 'pos' ? 'pos.sell' : 'wholesale.sell';
    if (!can(u, need)) throw new ForbiddenException(tr('এই ধরনের বিক্রির অনুমতি নেই', 'You are not allowed to make this kind of sale'));
    assertWarehouse(u, b.warehouseId);
    if (b.discount > 0 && !can(u, 'sales.discount')) throw new ForbiddenException(tr('Discount দেওয়ার অনুমতি নেই', 'You are not allowed to give discounts'));
    await this.checkLines(em, b.items, u);
    const { warehouse, source, zone } = await this.refs(em, b);
    const calc = orderTotals(b.items, b.deliveryCharge, b.discount);
    if (calc.total < 0) throw new BadRequestException(tr('Discount মোট দামের বেশি হতে পারে না', 'Discount cannot exceed the total'));

    if (b.channel === 'online') {
      if (!b.customer?.phone && !b.customerId) throw new BadRequestException(tr('Customer-এর ফোন নম্বর দিন', 'Enter the customer’s phone number'));
      if (!b.customer?.address) throw new BadRequestException(tr('Delivery ঠিকানা দিন', 'Enter the delivery address'));
    }
    const customer = await this.resolveCustomer(em, b, b.channel === 'wholesale');

    const payments = (b.payments ?? []).filter((p) => p.amount > 0);
    const paid = round2(payments.reduce((s, p) => s + p.amount, 0));
    if (payments.length && !can(u, 'customers.pay') && b.channel === 'online') throw new ForbiddenException(tr('টাকা নেওয়ার অনুমতি নেই', 'You are not allowed to receive payments'));
    if (paid > calc.total) throw new BadRequestException(tr('পাওয়া টাকা মোট বিলের বেশি হতে পারে না', 'Payment cannot exceed the bill'));

    const due = round2(calc.total - paid);
    if (b.channel !== 'online' && due > 0) {
      if (!customer) throw new BadRequestException(tr(`বাকি ${due} টাকা — বাকিতে দিতে customer বাছুন`, `${due} unpaid — select a customer to sell on credit`));
      if (!can(u, 'wholesale.sell')) throw new ForbiddenException(tr('বাকিতে বিক্রির অনুমতি নেই; পুরো টাকা নিন', 'You are not allowed to sell on credit; take full payment'));
      if (customer.creditLimit != null && !can(u, 'sales.credit_override')) {
        const now = await this.customerDue(em, customer.id);
        if (now + due > customer.creditLimit) throw new BadRequestException(tr(
          `${customer.name}-এর বাকির সীমা ${customer.creditLimit}; এখন বাকি ${now}, এই বিক্রিতে আরও ${due} — সীমা পার হয়`,
          `${customer.name}'s credit limit is ${customer.creditLimit}; current due ${now}, this sale adds ${due} — over the limit`));
      }
    }
    if (customer?.blacklisted && b.channel === 'online' && !can(u, 'sales.credit_override')) {
      throw new BadRequestException(tr(`${customer.name} blacklist-এ আছেন; Manager ছাড়া অর্ডার নেওয়া যাবে না`, `${customer.name} is blacklisted; only a manager can take this order`));
    }

    const online = b.channel === 'online';
    const status: OrderStatus = online ? (b.confirm ? 'confirmed' : 'pending') : 'completed';
    const o = em.create(SalesOrder, {
      code: await nextDocCode(em, CODE_PREFIX[b.channel], b.date), channel: b.channel, status, date: b.date,
      saleDate: online ? null : b.date, finalTotal: online ? null : calc.total,
      customer, customerName: b.customer?.name || customer?.name || null, customerPhone: b.customer?.phone || customer?.phone || null,
      address: b.customer?.address ?? (online ? customer?.address : null) ?? null, district: b.customer?.district ?? (online ? customer?.district : null) ?? null,
      source: source ?? customer?.source ?? null, warehouse, zone,
      subtotal: calc.subtotal, deliveryCharge: b.deliveryCharge, discount: b.discount, total: calc.total,
      courierCharge: 0, codCharge: 0, returnCharge: 0, packagingCost: 0,
      confirmedAt: status === 'confirmed' ? new Date() : null, closedAt: online ? null : new Date(),
      note: b.note ?? null, createdBy: { id: u.id } as any,
      items: b.items.map((i, k) => em.create(SalesOrderItem, { variant: { id: i.variantId } as any, quantity: i.quantity, unitPrice: i.unitPrice, lineTotal: calc.lines[k], returnedQty: 0, damagedQty: 0 })),
    });
    await em.save(o);
    const full = await this.load(em, o.id);
    if (status === 'confirmed') await this.stock.reserveMany(em, this.reserveLines(full, 1), { allowNegative: can(u, 'stock.allow_negative') });
    if (status === 'completed') await this.shipStock(em, full, b.date, u);
    await this.event(em, o.id, null, status, u.id);
    for (const p of payments) await this.pay(em, { date: b.date, accountId: p.accountId, amount: p.amount, kind: 'receive', customerId: customer?.id, orderId: o.id, orderCode: o.code, userId: u.id });
    return { id: o.id, code: o.code, status, total: calc.total, paid, due: Math.max(due, 0) };
  }

  // ───────── বদলানো (ship-এর আগে) ─────────

  async update(em: EntityManager, id: number, b: Omit<OrderInput, 'channel' | 'confirm' | 'payments'>, u: AuthUser) {
    const o = await this.load(em, id, u);
    this.expect(o, EDITABLE, 'online');
    assertWarehouse(u, b.warehouseId);
    if (b.discount > o.discount && !can(u, 'sales.discount')) throw new ForbiddenException(tr('Discount দেওয়ার অনুমতি নেই', 'You are not allowed to give discounts'));
    await this.checkLines(em, b.items, u);
    const { warehouse, source, zone } = await this.refs(em, b);
    const calc = orderTotals(b.items, b.deliveryCharge, b.discount);
    if (calc.total < 0) throw new BadRequestException(tr('Discount মোট দামের বেশি হতে পারে না', 'Discount cannot exceed the total'));
    const paid = await this.netPaid(em, id);
    if (paid > calc.total) throw new BadRequestException(tr(`আগে ${paid} টাকা নেওয়া হয়েছে; বিল তার কম হতে পারে না`, `${paid} has already been paid; the bill cannot be lower`));
    const customer = await this.resolveCustomer(em, b, false);

    // আটকানো মাল আগে ছেড়ে নতুন করে আটকানো
    const reserved = RESERVED.includes(o.status);
    if (reserved) await this.stock.reserveMany(em, this.reserveLines(o, -1));

    const changes: string[] = [];
    if (o.total !== calc.total) changes.push(`${tr('মোট', 'Total')} ${o.total} → ${calc.total}`);
    if (o.deliveryCharge !== b.deliveryCharge) changes.push(`${tr('Delivery charge', 'Delivery charge')} ${o.deliveryCharge} → ${b.deliveryCharge}`);
    if (o.discount !== b.discount) changes.push(`Discount ${o.discount} → ${b.discount}`);
    if (o.warehouse.id !== warehouse.id) changes.push(`${tr('গুদাম', 'Warehouse')} ${o.warehouse.name} → ${warehouse.name}`);

    await em.delete(SalesOrderItem, { order: { id } });
    Object.assign(o, {
      warehouse, source, zone, customer: customer ?? o.customer,
      customerName: b.customer?.name ?? o.customerName, customerPhone: b.customer?.phone ?? o.customerPhone,
      address: b.customer?.address ?? o.address, district: b.customer?.district ?? o.district,
      subtotal: calc.subtotal, deliveryCharge: b.deliveryCharge, discount: b.discount, total: calc.total, note: b.note ?? null,
      items: b.items.map((i, k) => em.create(SalesOrderItem, { variant: { id: i.variantId } as any, quantity: i.quantity, unitPrice: i.unitPrice, lineTotal: calc.lines[k], returnedQty: 0, damagedQty: 0 })),
    });
    await em.save(o);
    const fresh = await this.load(em, id);
    if (reserved) await this.stock.reserveMany(em, this.reserveLines(fresh, 1), { allowNegative: can(u, 'stock.allow_negative') });
    await this.event(em, id, o.status, o.status, u.id, `${tr('বদলানো হয়েছে', 'Edited')}${changes.length ? ': ' + changes.join(', ') : ''}`);
    return { id, code: o.code };
  }

  // ───────── অবস্থা বদল (online) ─────────

  async confirm(em: EntityManager, id: number, u: AuthUser) {
    const o = await this.load(em, id, u);
    this.expect(o, ['pending'], 'online');
    await this.stock.reserveMany(em, this.reserveLines(o, 1), { allowNegative: can(u, 'stock.allow_negative') });
    await em.update(SalesOrder, id, { status: 'confirmed', confirmedAt: new Date() });
    await this.event(em, id, o.status, 'confirmed', u.id);
    return { id, status: 'confirmed' };
  }

  async pack(em: EntityManager, id: number, b: { packagingCost?: number | null }, u: AuthUser) {
    const o = await this.load(em, id, u);
    this.expect(o, ['confirmed'], 'online');
    await em.update(SalesOrder, id, { status: 'packed', ...(b.packagingCost != null ? { packagingCost: b.packagingCost } : {}) });
    await this.event(em, id, o.status, 'packed', u.id);
    return { id, status: 'packed' };
  }

  /** Ship: আটকানো মাল ছেড়ে হাতের stock থেকে কমে; COD = মোট − আগে পাওয়া */
  async ship(em: EntityManager, id: number, b: {
    courierId: number; trackingCode?: string | null; courierCharge?: number | null; packagingCost?: number | null; date?: string;
    /** courier API দিয়ে পাঠালে */
    api?: { consignmentId: string; rawStatus?: string | null; meta?: Record<string, any> | null } | null;
  }, u: AuthUser) {
    const o = await this.load(em, id, u);
    this.expect(o, ['pending', 'confirmed', 'packed'], 'online');
    const courier = await em.findOne(CourierAccount, { where: { id: b.courierId } });
    if (!courier || !courier.active) throw new BadRequestException(tr('Courier account পাওয়া যায়নি বা বন্ধ', 'Courier account not found or inactive'));
    if (RESERVED.includes(o.status)) await this.stock.reserveMany(em, this.reserveLines(o, -1));
    const date = b.date ?? todayDhaka();
    await this.shipStock(em, o, date, u);
    const paid = await this.netPaid(em, id);
    await em.update(SalesOrder, id, {
      status: 'shipped', courier, trackingCode: b.trackingCode || null, codAmount: round2(Math.max(o.total - paid, 0)),
      courierCharge: b.courierCharge ?? o.courierCharge, ...(b.packagingCost != null ? { packagingCost: b.packagingCost } : {}),
      shippedAt: new Date(), confirmedAt: o.confirmedAt ?? new Date(),
      ...(b.api ? { consignmentId: b.api.consignmentId, courierStatus: b.api.rawStatus ?? null, courierStatusAt: new Date(), courierMeta: b.api.meta ?? null, courierAlert: null } : {}),
    });
    await this.event(em, id, o.status, 'shipped', u.id, [courier.name, b.trackingCode].filter(Boolean).join(' · '));
    return { id, status: 'shipped' };
  }

  /**
   * Delivered: বিক্রি এই দিনে গোনা হয়।
   * returns দিলে আংশিক (partial): customer যা নেয়নি তা ফেরত হিসেবে, COD সেই অনুযায়ী কম।
   * codCollected না দিলে = রাখা পণ্য + delivery − discount − আগে পাওয়া
   */
  async deliver(em: EntityManager, id: number, b: { date: string; codCollected?: number | null; courierCharge?: number | null; codCharge?: number | null; returnCharge?: number | null; returns?: { itemId: number; quantity: number }[]; note?: string | null }, u: AuthUser) {
    const o = await this.load(em, id, u);
    this.expect(o, ['shipped'], 'online');
    const ret = new Map((b.returns ?? []).filter((r) => r.quantity > 0).map((r) => [r.itemId, r.quantity]));
    for (const [itemId, q] of ret) {
      const it = o.items.find((i) => i.id === itemId);
      if (!it) throw new BadRequestException(tr('ফেরতের লাইন এই অর্ডারের নয়', 'Return line does not belong to this order'));
      if (q > it.quantity) throw new BadRequestException(tr(`${it.variant.product.name}: ফেরত পাঠানোর চেয়ে বেশি হতে পারে না`, `${it.variant.product.name}: cannot return more than was sent`));
      it.returnedQty = round3(q);
      await em.update(SalesOrderItem, it.id, { returnedQty: it.returnedQty });
    }
    const partial = ret.size > 0;
    if (partial && o.items.every((i) => i.returnedQty >= i.quantity)) throw new BadRequestException(tr('সব পণ্য ফেরত হলে "Returned" করুন', 'If everything came back, mark it "Returned"'));
    const paid = await this.netPaid(em, id);
    const expected = round2(Math.max(keptValue(o.items) + o.deliveryCharge - o.discount - paid, 0));
    const codCollected = round2(b.codCollected ?? (partial ? expected : o.codAmount ?? expected));
    const status: OrderStatus = partial ? 'partial' : 'delivered';
    await em.update(SalesOrder, id, {
      status, saleDate: b.date, closedAt: new Date(), codCollected, finalTotal: round2(paid + codCollected), courierAlert: null,
      courierCharge: b.courierCharge ?? o.courierCharge, codCharge: b.codCharge ?? o.codCharge, returnCharge: b.returnCharge ?? o.returnCharge,
    });
    const diff = round2(codCollected - (partial ? expected : o.codAmount ?? expected));
    await this.event(em, id, o.status, status, u.id, [b.note, diff ? `${tr('COD পার্থক্য', 'COD difference')} ${diff}` : null].filter(Boolean).join(' · ') || null);
    return { id, status };
  }

  /** পুরো ফেরত: বিক্রি হয় না; courier ও return charge ক্ষতি। আগে পাওয়া টাকা থাকলে আলাদা করে ফেরত দেওয়া যায় */
  async markReturned(em: EntityManager, id: number, b: { date: string; courierCharge?: number | null; returnCharge?: number | null; note?: string | null }, u: AuthUser) {
    const o = await this.load(em, id, u);
    this.expect(o, ['shipped'], 'online');
    for (const it of o.items) await em.update(SalesOrderItem, it.id, { returnedQty: it.quantity });
    const paid = await this.netPaid(em, id);
    await em.update(SalesOrder, id, {
      status: 'returned', saleDate: b.date, closedAt: new Date(), codCollected: 0, finalTotal: paid, courierAlert: null,
      courierCharge: b.courierCharge ?? o.courierCharge, returnCharge: b.returnCharge ?? o.returnCharge,
    });
    await this.event(em, id, o.status, 'returned', u.id, b.note);
    return { id, status: 'returned' };
  }

  /** Courier-এর সতর্কতা দেখা হয়েছে: সরিয়ে দেওয়া (কারণসহ ইতিহাসে থাকে) */
  async clearCourierAlert(em: EntityManager, id: number, note: string | null, u: AuthUser) {
    const o = await this.load(em, id, u);
    if (!o.courierAlert) return { id, courierAlert: null };
    await em.update(SalesOrder, id, { courierAlert: null });
    await this.event(em, id, o.status, o.status, u.id, `${tr('Courier সতর্কতা দেখা হয়েছে', 'Courier alert resolved')}: ${o.courierAlert}${note ? ' · ' + note : ''}`);
    return { id, courierAlert: null };
  }

  /** ফেরত মাল গুদামে গুনে নেওয়া: ভালোটা stock-এ ফেরে (যে দামে বের হয়েছিল), নষ্টটা ক্ষতি */
  async receiveReturn(em: EntityManager, id: number, b: { warehouseId?: number | null; lines: { itemId: number; good: number; damaged: number }[]; note?: string | null }, u: AuthUser) {
    const o = await this.load(em, id, u);
    this.expect(o, ['returned', 'partial'], 'online');
    if (o.returnReceivedAt) throw new BadRequestException(tr('ফেরত মাল আগেই নেওয়া হয়েছে', 'Returned goods were already received'));
    const whId = b.warehouseId ?? o.warehouse.id;
    assertWarehouse(u, whId);
    const wh = await em.findOne(Warehouse, { where: { id: whId, active: true } });
    if (!wh) throw new BadRequestException(tr('গুদাম পাওয়া যায়নি', 'Warehouse not found'));
    const byId = new Map(b.lines.map((l) => [l.itemId, l]));
    const moves = [];
    for (const it of o.items.filter((i) => i.returnedQty > 0)) {
      const l = byId.get(it.id) ?? { good: it.returnedQty, damaged: 0 };
      if (l.good < 0 || l.damaged < 0 || round3(l.good + l.damaged) !== round3(it.returnedQty)) {
        throw new BadRequestException(tr(`${it.variant.product.name}: ভালো + নষ্ট = ফেরত (${it.returnedQty}) হতে হবে`, `${it.variant.product.name}: good + damaged must equal returned (${it.returnedQty})`));
      }
      await em.update(SalesOrderItem, it.id, { damagedQty: round3(l.damaged) });
      if (l.good > 0) moves.push({ date: todayDhaka(), type: 'sale_return' as const, variantId: it.variant.id, warehouseId: wh.id, quantity: l.good, unitCost: it.unitCost ?? undefined, refType: 'order', refId: o.id, refCode: o.code, note: b.note ?? null, userId: u.id });
    }
    if (moves.length) await this.stock.moveMany(em, moves);
    await em.update(SalesOrder, id, { returnReceivedAt: new Date() });
    await this.event(em, id, o.status, o.status, u.id, `${tr('ফেরত মাল গুদামে নেওয়া হয়েছে', 'Returned goods received')} (${wh.name})${b.note ? ' · ' + b.note : ''}`);
    return { id };
  }

  /**
   * বাতিল: online ship-এর আগে (আটকানো মাল ছাড়ে)।
   * দোকান/wholesale-এ সম্পন্ন বিক্রি বাতিল = পুরো ফেরত: মাল stock-এ ফেরে।
   * refund দিলে টাকা ফেরত; না দিলে customer-এর কাছে জমা (walk-in হলে ফেরত দিতেই হবে)
   */
  async cancel(em: EntityManager, id: number, b: { reason: string; refund?: PaymentInput | null }, u: AuthUser) {
    const o = await this.load(em, id, u);
    if (o.channel === 'online') this.expect(o, EDITABLE);
    else this.expect(o, ['completed']);
    if (RESERVED.includes(o.status)) await this.stock.reserveMany(em, this.reserveLines(o, -1));
    if (o.status === 'completed') {
      await this.stock.moveMany(em, o.items.map((i) => ({
        date: todayDhaka(), type: 'sale_return' as const, variantId: i.variant.id, warehouseId: o.warehouse.id, quantity: i.quantity,
        unitCost: i.unitCost ?? undefined, refType: 'order', refId: o.id, refCode: o.code, note: `${tr('বাতিল', 'Cancelled')}: ${b.reason}`, userId: u.id,
      })));
    }
    const paid = await this.netPaid(em, id);
    const refund = b.refund && b.refund.amount > 0 ? b.refund : null;
    if (refund && refund.amount > paid) throw new BadRequestException(tr(`ফেরত ${paid} টাকার বেশি হতে পারে না`, `Refund cannot exceed ${paid}`));
    if (paid > 0 && (o.channel === 'online' || !o.customer) && (!refund || refund.amount !== paid)) {
      throw new BadRequestException(o.channel === 'online'
        ? tr(`এই অর্ডারে ${paid} টাকা advance নেওয়া হয়েছে — বাতিলের সময় পুরোটা ফেরত দিন`, `${paid} was taken as advance — refund it in full to cancel`)
        : tr(`Customer ছাড়া বিক্রি — নেওয়া ${paid} টাকা পুরোটা ফেরত দিতে হবে`, `Walk-in sale — the full ${paid} must be refunded`));
    }
    if (refund) {
      if (!can(u, 'customers.pay')) throw new ForbiddenException(tr('টাকা ফেরতের অনুমতি নেই', 'You are not allowed to refund'));
      await this.pay(em, { date: todayDhaka(), accountId: refund.accountId, amount: refund.amount, kind: 'refund', customerId: o.customer?.id, orderId: id, orderCode: o.code, note: b.reason, userId: u.id });
    }
    await em.update(SalesOrder, id, { status: 'cancelled', cancelReason: b.reason, closedAt: new Date(), saleDate: null, finalTotal: null });
    await this.event(em, id, o.status, 'cancelled', u.id, b.reason);
    return { id, status: 'cancelled' };
  }

  /** অর্ডারে টাকা নেওয়া (advance বা বাকি) বা ফেরত */
  async orderPayment(em: EntityManager, id: number, b: { date: string; accountId: number; amount: number; kind: 'receive' | 'refund'; note?: string | null }, u: AuthUser) {
    const o = await this.load(em, id, u);
    const paid = await this.netPaid(em, id);
    if (b.kind === 'receive') {
      if (o.channel === 'online' && !EDITABLE.includes(o.status)) throw new BadRequestException(tr('Ship হওয়ার পরে টাকা courier আদায় করে; এখানে advance নেওয়া যায় না', 'After shipping the courier collects payment; advance is not possible now'));
      if (o.status === 'cancelled') throw new BadRequestException(tr('বাতিল অর্ডারে টাকা নেওয়া যায় না', 'Cannot take payment on a cancelled order'));
      const bill = o.finalTotal ?? o.total;
      if (round2(paid + b.amount) > bill) throw new BadRequestException(tr(`বাকি আছে ${round2(bill - paid)}; এর বেশি নেওয়া যাবে না`, `Only ${round2(bill - paid)} is due; cannot take more`));
    } else if (b.amount > paid) throw new BadRequestException(tr(`ফেরত ${paid} টাকার বেশি হতে পারে না`, `Refund cannot exceed ${paid}`));
    const p = await this.pay(em, { ...b, customerId: o.customer?.id, orderId: id, orderCode: o.code, userId: u.id });
    await this.event(em, id, o.status, o.status, u.id, `${b.kind === 'refund' ? tr('টাকা ফেরত', 'Refund') : tr('টাকা নেওয়া', 'Payment')} ${b.amount} (${p.account.name})`);
    return { id: p.id, code: p.code };
  }

  /** টাকা নেওয়া বাতিল (ভুল entry): উল্টো ledger সারি */
  async voidPayment(em: EntityManager, paymentId: number, reason: string, u: AuthUser) {
    await em.query(`SELECT id FROM customer_payment WHERE id = $1 FOR UPDATE`, [paymentId]);
    const p = await em.findOne(CustomerPayment, { where: { id: paymentId }, relations: { order: true } });
    if (!p) throw new NotFoundException();
    if (p.voidedAt) throw new BadRequestException(tr('আগেই বাতিল', 'Already voided'));
    if (p.order) {
      const o = await this.load(em, p.order.id, u);
      // online-এ ship-এর পর advance বাতিল করলে COD-এর হিসাব ভেঙে যায়
      if (o.channel === 'online' && !EDITABLE.includes(o.status) && o.status !== 'cancelled') throw new BadRequestException(tr('Ship হওয়া অর্ডারের টাকা বাতিল করা যায় না', 'Cannot void a payment on a shipped order'));
      await this.event(em, o.id, o.status, o.status, u.id, `${tr('টাকা বাতিল', 'Payment voided')} ${p.code}: ${reason}`);
    }
    await em.update(CustomerPayment, paymentId, { voidedAt: new Date(), voidReason: reason });
    await reverseEntries(em, 'customer_payment', paymentId, todayDhaka(), `${tr('বাতিল', 'Voided')}: ${reason}`, u.id);
    return { ok: true };
  }
}
