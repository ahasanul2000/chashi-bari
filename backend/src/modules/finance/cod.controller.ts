import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AuthUser, CurrentUser, Perm } from '../../auth/decorators';
import { tr, ze } from '../../common/i18n';
import { activeAccount, postEntry, reverseEntries, todayDhaka } from '../../common/money';
import { ListQuery, like } from '../../common/pagination';
import { nextDocCode } from '../../common/sequence';
import { parse, round2, zs } from '../../common/validation';
import { CourierAccount, CourierPayout, CourierPayoutItem, Setting } from '../../entities';
import { DEFAULT_SETTINGS } from '../settings/registry';

/** courier-এর কাছে প্রতিটা শেষ হওয়া অর্ডারের নিট পাওনা (SQL-এ, order-math.courierNet-এর সমান) */
export const NET_SQL = `CASE WHEN o.status IN ('delivered', 'partial') THEN COALESCE(o."codCollected", 0) - o."courierCharge" - o."codCharge" - o."returnCharge"
                      WHEN o.status = 'returned' THEN -(o."courierCharge" + o."returnCharge") ELSE 0 END`;
/** এখনো কোনো (চালু) payout-এ ধরা হয়নি */
export const UNSETTLED_SQL = `NOT EXISTS (SELECT 1 FROM courier_payout_item i JOIN courier_payout p ON p.id = i."payoutId" WHERE i."orderId" = o.id AND p."voidedAt" IS NULL)`;

@Controller('cod')
export class CodController {
  constructor(private ds: DataSource) {}

  private async alertDays() {
    const s = await this.ds.getRepository(Setting).findOne({ where: { key: 'orders' } });
    return Number({ ...DEFAULT_SETTINGS.orders, ...(s?.value ?? {}) }.codAlertDays);
  }

  /** প্রতিটা courier account: পথে কত, পাওনা কত, কত দিন ধরে আটকে */
  @Perm('cod.view') @Get('summary')
  async summary() {
    const days = await this.alertDays();
    const rows = await this.ds.query(
      `SELECT c.id, c.name, c.provider, c.active,
              COUNT(o.id) FILTER (WHERE o.status = 'shipped')::int AS "inTransit",
              COALESCE(SUM(o."codAmount") FILTER (WHERE o.status = 'shipped'), 0)::float AS "inTransitCod",
              COUNT(o.id) FILTER (WHERE o.status IN ('delivered', 'partial', 'returned') AND ${UNSETTLED_SQL})::int AS unsettled,
              COALESCE(SUM(${NET_SQL}) FILTER (WHERE o.status IN ('delivered', 'partial', 'returned') AND ${UNSETTLED_SQL}), 0)::float AS receivable,
              MIN(o."saleDate") FILTER (WHERE o.status IN ('delivered', 'partial') AND ${UNSETTLED_SQL}) AS "oldestDate",
              COUNT(o.id) FILTER (WHERE o.status IN ('delivered', 'partial') AND ${UNSETTLED_SQL} AND o."saleDate" < (now() AT TIME ZONE 'Asia/Dhaka')::date - $1::int)::int AS overdue
       FROM courier_account c LEFT JOIN sales_order o ON o."courierId" = c.id
       GROUP BY c.id ORDER BY c.active DESC, c.name`, [days]);
    const total = round2(rows.reduce((s: number, r: any) => s + r.receivable, 0));
    return { alertDays: days, total, rows: rows.map((r: any) => ({ ...r, receivable: round2(r.receivable), inTransitCod: round2(r.inTransitCod) })) };
  }

  /** একটা courier-এর এখনো না মেলানো অর্ডার: payout লেখার সময় বাছাই */
  @Perm('cod.view') @Get('unsettled')
  async unsettled(@Query('courierId') courierId: string) {
    const days = await this.alertDays();
    return this.ds.query(
      `SELECT o.id, o.code, o.status, o."saleDate", o."trackingCode", o."customerName", o."codAmount"::float AS "codAmount", o."codCollected"::float AS "codCollected",
              o."courierCharge"::float AS "courierCharge", o."codCharge"::float AS "codCharge", o."returnCharge"::float AS "returnCharge",
              (${NET_SQL})::float AS net, ((now() AT TIME ZONE 'Asia/Dhaka')::date - o."saleDate") AS age,
              (o.status <> 'returned' AND o."saleDate" < (now() AT TIME ZONE 'Asia/Dhaka')::date - $2::int) AS overdue
       FROM sales_order o WHERE o."courierId" = $1 AND o.status IN ('delivered', 'partial', 'returned') AND ${UNSETTLED_SQL}
       ORDER BY o."saleDate", o.id`, [Number(courierId), days]);
  }

  @Perm('cod.view') @Get('payouts')
  async list(@Query() q: ListQuery) {
    const page = Math.max(1, Number(q.page) || 1), pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 25));
    const qb = this.ds.getRepository(CourierPayout).createQueryBuilder('p').leftJoinAndSelect('p.courier', 'c').leftJoinAndSelect('p.account', 'a').leftJoinAndSelect('p.createdBy', 'cb');
    if (q.courierId) qb.andWhere('c.id = :c', { c: Number(q.courierId) });
    if (q.from) qb.andWhere('p.date >= :from', { from: q.from });
    if (q.to) qb.andWhere('p.date <= :to', { to: q.to });
    if (q.q) qb.andWhere('(p.code ILIKE :q OR p.reference ILIKE :q)', { q: like(q.q) });
    qb.orderBy('p.date', 'DESC').addOrderBy('p.id', 'DESC');
    const [rows, total] = await qb.skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
    const cnt = rows.length ? await this.ds.query(`SELECT "payoutId" AS id, COUNT(*)::int AS n FROM courier_payout_item WHERE "payoutId" = ANY($1) GROUP BY "payoutId"`, [rows.map((r) => r.id)]) : [];
    const cm = new Map<number, number>(cnt.map((r: any) => [r.id, r.n]));
    return { total, page, pageSize, rows: rows.map((p: any) => ({ ...p, itemCount: cm.get(p.id) ?? 0, courier: { id: p.courier.id, name: p.courier.name }, account: { id: p.account.id, name: p.account.name }, createdBy: p.createdBy?.name ?? null })) };
  }

  @Perm('cod.view') @Get('payouts/:id')
  async get(@Param('id', ParseIntPipe) id: number) {
    const p = await this.ds.getRepository(CourierPayout).findOne({ where: { id }, relations: { items: true } });
    if (!p) throw new NotFoundException();
    return {
      ...p, courier: { id: p.courier.id, name: p.courier.name }, account: { id: p.account.id, name: p.account.name }, createdBy: p.createdBy?.name ?? null,
      items: p.items.map((i) => ({ id: i.id, amount: i.amount, order: { id: i.order.id, code: i.order.code, status: i.order.status, trackingCode: i.order.trackingCode, customerName: i.order.customerName, saleDate: i.order.saleDate } })),
    };
  }

  /** Courier টাকা পাঠাল: কোন কোন অর্ডারের, কত। মোট টাকা account-এ ঢোকে */
  @Perm('cod.payout') @Post('payouts')
  async create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({
      date: zs.pastDate(), courierId: zs.id(['Courier', 'Courier']), accountId: zs.id(['Account', 'Account']), reference: zs.optText(80), note: zs.optText(1000),
      items: z.array(z.object({ orderId: zs.id(['অর্ডার', 'Order']), amount: z.coerce.number() })).min(1, ze('কমপক্ষে একটা অর্ডার বাছুন', 'Select at least one order')).max(1000),
    }), body);
    const ids = b.items.map((i) => i.orderId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException(tr('একই অর্ডার দুবার', 'The same order appears twice'));
    return this.ds.transaction(async (em) => {
      const courier = await em.findOne(CourierAccount, { where: { id: b.courierId } });
      if (!courier) throw new BadRequestException(tr('Courier পাওয়া যায়নি', 'Courier not found'));
      const account = await activeAccount(em, b.accountId);
      await em.query(`SELECT id FROM sales_order WHERE id = ANY($1) ORDER BY id FOR UPDATE`, [ids]);
      const ok = await em.query(`SELECT o.id FROM sales_order o WHERE o.id = ANY($1) AND o."courierId" = $2 AND o.status IN ('delivered', 'partial', 'returned') AND ${UNSETTLED_SQL}`, [ids, courier.id]);
      if (ok.length !== ids.length) throw new BadRequestException(tr('কিছু অর্ডার এই courier-এর নয়, শেষ হয়নি বা আগেই মেলানো হয়েছে; পাতা refresh করুন', 'Some orders are not from this courier, not finished, or already settled; refresh the page'));
      const amount = round2(b.items.reduce((s, i) => s + i.amount, 0));
      const p = await em.save(em.create(CourierPayout, {
        code: await nextDocCode(em, 'CO', b.date), date: b.date, courier, account, amount, reference: b.reference ?? null, note: b.note ?? null, createdBy: { id: u.id } as any,
        items: b.items.map((i) => em.create(CourierPayoutItem, { order: { id: i.orderId } as any, amount: round2(i.amount) })),
      }));
      await postEntry(em, { date: b.date, accountId: account.id, kind: 'courier_payout', amount, refType: 'courier_payout', refId: p.id, refCode: p.code, note: [courier.name, b.reference].filter(Boolean).join(' · '), userId: u.id });
      return { id: p.id, code: p.code, amount };
    });
  }

  @Perm('cod.payout') @Post('payouts/:id/void')
  async void(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const { reason } = parse(z.object({ reason: zs.text(['বাতিলের কারণ', 'Reason for cancelling'], 500) }), body);
    return this.ds.transaction(async (em) => {
      await em.query(`SELECT id FROM courier_payout WHERE id = $1 FOR UPDATE`, [id]);
      const p = await em.findOne(CourierPayout, { where: { id } });
      if (!p) throw new NotFoundException();
      if (p.voidedAt) throw new BadRequestException(tr('আগেই বাতিল', 'Already voided'));
      await em.update(CourierPayout, id, { voidedAt: new Date(), voidReason: reason });
      await reverseEntries(em, 'courier_payout', id, todayDhaka(), `${tr('বাতিল', 'Voided')}: ${reason}`, u.id);
      return { ok: true };
    });
  }
}
