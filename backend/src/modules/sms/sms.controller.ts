import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AnyPerm, AuthUser, CurrentUser, Perm } from '../../auth/decorators';
import { mask } from '../../common/crypto';
import { tr, ze } from '../../common/i18n';
import { ListQuery, like } from '../../common/pagination';
import { parse, zs } from '../../common/validation';
import { SalesOrder, SmsLog } from '../../entities';
import { SMS_PROVIDERS, smsParts } from './sms.providers';
import { DEFAULT_SMS, SMS_EVENTS, SmsService } from './sms.service';

const text = (max: number) => z.string().max(max, ze('লেখা অনেক বড়', 'Text is too long'));

@Controller('sms')
export class SmsController {
  constructor(private ds: DataSource, private sms: SmsService) {}

  /** Settings: gateway, চালু/বন্ধ, প্রতিটা ঘটনার message। গোপন key লুকানো */
  @Perm('settings.sms') @Get('settings')
  async getSettings() {
    const s = await this.sms.settings();
    const shown = (key: string) => {
      const creds = this.sms.creds(s, key);
      const p = SMS_PROVIDERS.find((x) => x.key === key);
      return Object.fromEntries((p?.fields ?? []).map((f) => [f.key, creds[f.key] ? (f.secret ? mask(String(creds[f.key])) : String(creds[f.key])) : '']));
    };
    return {
      enabled: s.enabled, provider: s.provider, events: s.events,
      creds: shown(s.provider),
      /** প্রতিটা gateway-এর আগে রাখা key (লুকানো) — gateway বদলালে UI দেখায় */
      savedCreds: Object.fromEntries(SMS_PROVIDERS.map((x) => [x.key, shown(x.key)])),
      /** "আগের লেখায় ফেরত"-এর জন্য */
      defaults: Object.fromEntries(SMS_EVENTS.map((e) => [e, DEFAULT_SMS.events[e].text])),
      providers: SMS_PROVIDERS.map((x) => ({ key: x.key, label: tr(...x.label), hasBalance: !!x.balance, fields: x.fields.map((f) => ({ ...f, label: tr(...f.label) })) })),
    };
  }

  @Perm('settings.sms') @Put('settings')
  async putSettings(@Body() body: any) {
    const ev = z.object({ on: z.boolean(), text: text(1000) });
    const b = parse(z.object({
      enabled: z.boolean(), provider: z.string(),
      events: z.object(Object.fromEntries(SMS_EVENTS.map((e) => [e, ev])) as Record<(typeof SMS_EVENTS)[number], typeof ev>),
      /** খালি বা লুকানো (••••) মান মানে আগেরটাই থাকবে */
      creds: z.record(z.string(), z.string().max(1000)).optional(),
    }), body);
    const creds = Object.fromEntries(Object.entries(b.creds ?? {}).map(([k, v]) => [k, v.trim()]));
    await this.sms.save({ enabled: b.enabled, provider: b.provider, events: b.events }, creds);
    return this.getSettings();
  }

  @Perm('settings.sms') @Get('balance')
  async balance() {
    const s = await this.sms.settings();
    const p = SMS_PROVIDERS.find((x) => x.key === s.provider);
    if (!p?.balance) return { balance: null };
    try { return { balance: await p.balance(this.sms.creds(s)) }; }
    catch (e: any) { return { balance: null, error: e?.message ?? String(e) }; }
  }

  /** Settings থেকে পরীক্ষা: SMS বন্ধ থাকলেও যায় */
  @Perm('settings.sms') @Post('test')
  test(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({ phone: z.string().min(1, tr('ফোন নম্বর দিন', 'Enter a phone number')), message: text(1000).optional() }), body);
    return this.sms.sendNow({ phone: b.phone, message: b.message?.trim() || tr('পরীক্ষামূলক SMS — {business}', 'Test SMS — {business}'), event: 'test', userId: u.id });
  }

  /** Message-এর নমুনা: অর্ডার দিলে আসল নাম-নম্বর বসিয়ে, কত SMS লাগবে সহ */
  @AnyPerm('sms.send', 'settings.sms') @Post('preview')
  async preview(@Body() body: any) {
    const b = parse(z.object({ text: text(1000), orderId: zs.optId(), sample: z.boolean().optional() }), body);
    let o: SalesOrder | null = null;
    if (b.orderId) o = await this.ds.manager.findOne(SalesOrder, { where: { id: b.orderId } });
    else if (b.sample !== false) {
      const [last] = await this.ds.query(`SELECT id FROM sales_order WHERE channel = 'online' AND "trackingCode" IS NOT NULL ORDER BY id DESC LIMIT 1`);
      if (last) o = await this.ds.manager.findOne(SalesOrder, { where: { id: last.id } });
    }
    const message = await this.sms.render(this.ds.manager, b.text, o);
    return { message, ...smsParts(message), sampleOrder: o?.code ?? null };
  }

  @Perm('sms.send') @Post('send')
  send(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({ phone: z.string().min(1, tr('ফোন নম্বর দিন', 'Enter a phone number')), message: text(1000).refine((s) => s.trim().length > 0, tr('Message লিখুন', 'Write a message')), orderId: zs.optId() }), body);
    return this.sms.sendNow({ ...b, event: 'manual', userId: u.id });
  }

  @Perm('sms.send') @Post('logs/:id/retry')
  async retry(@Param('id', ParseIntPipe) id: number) {
    const l = await this.sms.retry(id);
    return l && { id: l.id, phone: l.phone, message: l.message, event: l.event, status: l.status, provider: l.provider, parts: l.parts, error: l.error, createdAt: l.createdAt, order: l.order ? { id: l.order.id, code: l.order.code } : null, createdBy: l.createdBy?.name ?? null };
  }

  /** অর্ডারের পাতায় শুধু সেই অর্ডারের SMS: orders.view দিয়েই দেখা যায় */
  @AnyPerm('sms.view', 'orders.view') @Get('logs')
  async logs(@Query() q: ListQuery, @CurrentUser() u: AuthUser) {
    const page = Math.max(1, Number(q.page) || 1), pageSize = Math.min(200, Math.max(1, Number(q.pageSize) || 25));
    const qb = this.ds.getRepository(SmsLog).createQueryBuilder('l').leftJoinAndSelect('l.order', 'o').leftJoinAndSelect('l.createdBy', 'cb');
    if (q.orderId) qb.andWhere('o.id = :o', { o: Number(q.orderId) });
    else if (!u.permissions.includes('sms.view')) return { rows: [], total: 0, page, pageSize };
    if (q.status) qb.andWhere('l.status = :s', { s: q.status });
    if (q.event) qb.andWhere('l.event = :e', { e: q.event });
    if (q.from) qb.andWhere(`(l."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dhaka')::date >= :from`, { from: q.from });
    if (q.to) qb.andWhere(`(l."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dhaka')::date <= :to`, { to: q.to });
    if (q.q) qb.andWhere('(l.phone ILIKE :q OR l.message ILIKE :q OR o.code ILIKE :q)', { q: like(q.q) });
    qb.orderBy('l.id', 'DESC');
    const [rows, total] = await qb.skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
    const [counts] = await this.ds.query(`SELECT COUNT(*) FILTER (WHERE status = 'sent' AND provider <> 'log' AND "createdAt" > now() - interval '30 days')::int AS sent30,
      COALESCE(SUM(parts) FILTER (WHERE status = 'sent' AND provider <> 'log' AND "createdAt" > now() - interval '30 days'), 0)::int AS parts30,
      COUNT(*) FILTER (WHERE status = 'failed' AND "createdAt" > now() - interval '7 days')::int AS failed7 FROM sms_log`);
    return {
      total, page, pageSize, summary: counts,
      rows: rows.map((l) => ({
        id: l.id, phone: l.phone, message: l.message, event: l.event, status: l.status, provider: l.provider, parts: l.parts, error: l.error,
        createdAt: l.createdAt, order: l.order ? { id: l.order.id, code: l.order.code } : null, createdBy: l.createdBy?.name ?? null,
      })),
    };
  }
}
