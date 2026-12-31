import { Body, Controller, Get, HttpException, NotFoundException, Param, ParseIntPipe, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AnyPerm, AuthUser, CurrentUser, Perm, Public } from '../../auth/decorators';
import { tr } from '../../common/i18n';
import { parse, zs } from '../../common/validation';
import { CourierEvent, SalesOrder } from '../../entities';
import { CourierApiError } from './adapters/types';
import { CourierService, stateLabel } from './courier.service';

const ids = z.array(z.coerce.number().int().positive()).min(1).max(200);
const area = z.record(z.string(), z.object({ id: z.union([z.number(), z.string()]), name: z.string().max(200) }).nullable()).nullable();

@Controller('couriers')
export class CourierController {
  constructor(private ds: DataSource, private svc: CourierService) {}

  @Perm('couriers.manage') @Post(':id/test')
  test(@Param('id', ParseIntPipe) id: number) { return this.svc.test(id); }

  @AnyPerm('couriers.manage', 'cod.view') @Get(':id/balance')
  balance(@Param('id', ParseIntPipe) id: number) { return this.svc.balance(id); }

  /** Pathao: level=city → zone (city=) → area (zone=); RedX: level=area */
  @AnyPerm('orders.courier', 'couriers.manage') @Get(':id/locations')
  locations(@Param('id', ParseIntPipe) id: number, @Query('level') level: string, @Query('city') city?: string, @Query('zone') zone?: string) {
    return this.svc.locations(id, level, { city: city ? { id: city } : null, zone: zone ? { id: zone } : null });
  }

  /** পাঠানোর dialog: প্রতিটা অর্ডারের COD, ওজন, আগের এলাকা, সমস্যা */
  @Perm('orders.courier') @Post('prepare')
  prepare(@Body() body: any) {
    const b = parse(z.object({ courierId: zs.id(['Courier', 'Courier']), ids }), body);
    return this.svc.prepare(b.courierId, b.ids);
  }

  /** এক বা অনেক অর্ডার courier-এ পাঠানো (parcel তৈরি → Shipped) */
  @Perm('orders.courier') @Post('send')
  send(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({
      courierId: zs.id(['Courier', 'Courier']), ids,
      areas: z.record(z.string(), area).optional(),
      weights: z.record(z.string(), z.coerce.number().int().min(1).max(100000)).optional(),
      note: zs.optText(250),
    }), body);
    return this.svc.send(b as any, u);
  }

  @Perm('orders.courier') @Post('refresh/:orderId')
  refresh(@Param('orderId', ParseIntPipe) orderId: number, @CurrentUser() u: AuthUser) { return this.svc.refresh(orderId, u); }

  /** পথে থাকা সব parcel-এর খোঁজ এখনই */
  @Perm('orders.courier') @Post('sync')
  sync(@Body() body: any) {
    const b = parse(z.object({ courierId: zs.optId() }), body ?? {});
    return this.svc.syncAll('manual', b.courierId ?? undefined);
  }

  /** courier থেকে আসা status-এর ইতিহাস (অর্ডারের পাতায়) */
  @Perm('orders.view') @Get('events')
  async events(@Query('orderId') orderId: string, @CurrentUser() u: AuthUser) {
    const o = await this.ds.manager.findOne(SalesOrder, { where: { id: Number(orderId) } });
    if (!o || (u.warehouseIds && !u.warehouseIds.includes(o.warehouse.id))) throw new NotFoundException();
    const rows = await this.ds.getRepository(CourierEvent).find({ where: { order: { id: o.id } }, order: { id: 'DESC' }, take: 100 });
    return rows.map((e) => ({ id: e.id, source: e.source, rawStatus: e.rawStatus, status: e.status, statusLabel: e.status ? stateLabel(e.status) : null, message: e.message, codAmount: e.codAmount, charge: e.charge, action: e.action, error: e.error, at: e.createdAt }));
  }

  /** Courier-এর payment তালিকা (Steadfast) */
  @Perm('cod.view') @Get(':id/payments')
  payments(@Param('id', ParseIntPipe) id: number) { return this.svc.payments(id); }

  @Perm('cod.view') @Get(':id/payments/:pid')
  paymentLines(@Param('id', ParseIntPipe) id: number, @Param('pid') pid: string) { return this.svc.paymentLines(id, pid); }

  /** Courier-এর হিসাব থেকে copy করা লেখা (tracking/consignment/invoice নম্বর) → আমাদের অর্ডার */
  @Perm('cod.view') @Post(':id/match')
  match(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    const b = parse(z.object({ text: z.string().max(200_000) }), body);
    const codes = [...new Set(b.text.split(/[\s,;|]+/).map((x) => x.trim()).filter((x) => x.length >= 4 && x.length <= 60))].slice(0, 2000);
    return this.svc.match(id, codes.map((c) => ({ trackingCode: c })));
  }
}

/** Courier থেকে status (login ছাড়া; URL-এর গোপন token দিয়ে চেনা) */
@Controller('courier-webhook')
export class CourierWebhookController {
  constructor(private svc: CourierService) {}

  @Public() @Post(':token')
  async hook(@Param('token') token: string, @Req() req: Request, @Res() res: Response) {
    try {
      const r = await this.svc.webhook(token, req.headers as any, req.body);
      for (const [k, v] of Object.entries(r.headers ?? {})) res.setHeader(k, v);
      res.status(r.status ?? 200).json(r.body ?? { ok: true });
    } catch (e: any) {
      const status = e instanceof HttpException ? e.getStatus() : e instanceof CourierApiError && e.status ? e.status : 500; // 4xx দিলে courier আর পাঠায় না
      res.status(status).json({ message: status === 404 ? 'not found' : tr('ভুল', 'error') });
    }
  }
}
