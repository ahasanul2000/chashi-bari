import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AuthUser, CurrentUser, Perm } from '../../auth/decorators';
import { tr } from '../../common/i18n';
import { ListQuery, like } from '../../common/pagination';
import { parse, zs } from '../../common/validation';
import { Customer, CustomerPayment } from '../../entities';
import { OrdersService } from './orders.service';

@Controller('customer-payments')
export class CustomerPaymentsController {
  constructor(private ds: DataSource, private svc: OrdersService) {}

  @Perm('customers.balance') @Get()
  async list(@Query() q: ListQuery) {
    const page = Math.max(1, Number(q.page) || 1), pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 25));
    const qb = this.ds.getRepository(CustomerPayment).createQueryBuilder('p').leftJoinAndSelect('p.customer', 'c').leftJoinAndSelect('p.account', 'a')
      .leftJoinAndSelect('p.order', 'o').leftJoinAndSelect('p.createdBy', 'cb');
    if (q.customerId) qb.andWhere('c.id = :c', { c: Number(q.customerId) });
    if (q.accountId) qb.andWhere('a.id = :a', { a: Number(q.accountId) });
    if (q.kind) qb.andWhere('p.kind = :k', { k: q.kind });
    if (q.from) qb.andWhere('p.date >= :from', { from: q.from });
    if (q.to) qb.andWhere('p.date <= :to', { to: q.to });
    if (q.q) qb.andWhere('(p.code ILIKE :q OR c.name ILIKE :q OR o.code ILIKE :q)', { q: like(q.q) });
    qb.orderBy('p.date', q.sort === 'date:asc' ? 'ASC' : 'DESC').addOrderBy('p.id', 'DESC');
    const [rows, total] = await qb.skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
    return {
      total, page, pageSize,
      rows: rows.map((p) => ({
        id: p.id, code: p.code, date: p.date, kind: p.kind, amount: p.amount, note: p.note, voidedAt: p.voidedAt, voidReason: p.voidReason, createdAt: p.createdAt,
        account: { id: p.account.id, name: p.account.name }, customer: p.customer ? { id: p.customer.id, code: p.customer.code, name: p.customer.name } : null,
        order: p.order ? { id: p.order.id, code: p.order.code } : null, createdBy: p.createdBy?.name ?? null,
      })),
    };
  }

  /** বাকি আদায় (নির্দিষ্ট invoice-এ, বা না বাছলে পুরনো invoice থেকে শোধ ধরা হয়) */
  @Perm('customers.pay') @Post()
  async create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({
      customerId: zs.id(['Customer', 'Customer']), orderId: zs.optId(), date: zs.pastDate(), accountId: zs.id(['Account', 'Account']),
      amount: zs.qty(['টাকা', 'Amount']), kind: z.enum(['receive', 'refund']).default('receive'), note: zs.optText(500),
    }), body);
    return this.ds.transaction(async (em) => {
      const c = await em.findOne(Customer, { where: { id: b.customerId } });
      if (!c) throw new BadRequestException(tr('Customer পাওয়া যায়নি', 'Customer not found'));
      if (b.orderId) {
        const [o] = await em.query(`SELECT id FROM sales_order WHERE id = $1 AND "customerId" = $2`, [b.orderId, c.id]);
        if (!o) throw new BadRequestException(tr('এই customer-এর এই invoice পাওয়া যায়নি', 'This invoice does not belong to this customer'));
        return this.svc.orderPayment(em, b.orderId, b, u);
      }
      if (b.kind === 'refund') {
        const due = await this.svc.customerDue(em, c.id);
        if (-due < b.amount) throw new BadRequestException(tr(`Customer-এর জমা ${Math.max(-due, 0)}; এর বেশি ফেরত দেওয়া যায় না`, `The customer has ${Math.max(-due, 0)} in credit; cannot refund more`));
      }
      const p = await this.svc.pay(em, { ...b, customerId: c.id, orderId: null, note: b.note ?? null, userId: u.id });
      return { id: p.id, code: p.code };
    });
  }

  @Perm('customers.pay') @Post(':id/void')
  void(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const { reason } = parse(z.object({ reason: zs.text(['বাতিলের কারণ', 'Reason for cancelling'], 500) }), body);
    return this.ds.transaction((em) => this.svc.voidPayment(em, id, reason, u));
  }
}
