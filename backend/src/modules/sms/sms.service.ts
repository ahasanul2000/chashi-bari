import { BadRequestException, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { decryptJson, encryptJson } from '../../common/crypto';
import { tr } from '../../common/i18n';
import { normalizePhone } from '../../common/validation';
import { SalesOrder, Setting, SmsLog } from '../../entities';
import { DEFAULT_SETTINGS } from '../settings/registry';
import { trackingUrl } from '../courier/adapters';
import { smsParts, smsProvider, SmsCreds } from './sms.providers';

export const SMS_EVENTS = ['order_confirmed', 'order_shipped', 'order_delivered', 'order_returned'] as const;
export type SmsEvent = (typeof SMS_EVENTS)[number];
/** অর্ডারের কোন অবস্থায় কোন SMS */
export const STATUS_EVENT: Record<string, SmsEvent> = { confirmed: 'order_confirmed', shipped: 'order_shipped', delivered: 'order_delivered', partial: 'order_delivered', returned: 'order_returned' };

export interface SmsSettings {
  enabled: boolean;
  provider: string;
  /** encryptJson করা SmsCreds; API কখনো ফেরত দেয় না */
  secret?: string | null;
  events: Record<SmsEvent, { on: boolean; text: string }>;
}

export const DEFAULT_SMS: SmsSettings = {
  enabled: false,
  provider: 'log',
  secret: null,
  events: {
    order_confirmed: { on: true, text: 'প্রিয় {name}, আপনার অর্ডার {order} নিশ্চিত হয়েছে। মোট {total} টাকা। ধন্যবাদ — {business}' },
    order_shipped: { on: true, text: 'আপনার অর্ডার {order} {courier}-এ পাঠানো হয়েছে। Tracking: {tracking}। পণ্য হাতে পেয়ে {cod} টাকা দিন। — {business}' },
    order_delivered: { on: false, text: '{name}, আপনার অর্ডার {order} পৌঁছেছে। আমাদের সাথে থাকার জন্য ধন্যবাদ — {business}' },
    order_returned: { on: false, text: '{name}, আপনার অর্ডার {order} ফেরত এসেছে। কোনো সমস্যা হলে জানাবেন — {business}' },
  },
};

const fmt = (n: number | null | undefined) => (n == null ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }));
const to880 = (p: string) => '88' + normalizePhone(p);

@Injectable()
export class SmsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private log = new Logger('SMS');
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  constructor(private ds: DataSource) {}

  onApplicationBootstrap() {
    // queued SMS পাঠানো: অর্ডারের transaction শেষ হলে তবেই row দেখা যায়, তাই ভুলে rollback হওয়া অর্ডারের SMS যায় না
    if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL) this.timer = setInterval(() => void this.flush(), 15_000);
  }
  onApplicationShutdown() { if (this.timer) clearInterval(this.timer); }

  async settings(em: EntityManager = this.ds.manager): Promise<SmsSettings> {
    const s = await em.findOne(Setting, { where: { key: 'sms' } });
    const v = s?.value ?? {};
    return { ...DEFAULT_SMS, ...v, events: Object.fromEntries(SMS_EVENTS.map((e) => [e, { ...DEFAULT_SMS.events[e], ...(v.events?.[e] ?? {}) }])) as any };
  }

  /** প্রতিটা gateway-এর key আলাদা রাখা হয়, যাতে পরীক্ষা mode-এ গিয়ে ফিরলে key হারায় না */
  private allCreds(s: SmsSettings): Record<string, SmsCreds> { return decryptJson<Record<string, SmsCreds>>(s.secret ?? null) ?? {}; }
  creds(s: SmsSettings, provider = s.provider): SmsCreds { return this.allCreds(s)[provider] ?? {}; }

  async save(value: Omit<SmsSettings, 'secret'>, creds: SmsCreds | null) {
    const cur = await this.settings();
    const all = this.allCreds(cur);
    const p = smsProvider(value.provider);
    if (!p) throw new BadRequestException({ message: tr('SMS gateway বাছুন', 'Select an SMS gateway'), field: 'provider' });
    // গোপন key: খালি বা লুকানো (••••) = আগেরটা থাকবে; সাধারণ ঘর খালি করলে মুছে যায়
    const merged: SmsCreds = { ...(all[value.provider] ?? {}) };
    for (const f of p.fields) {
      const v = (creds as any)?.[f.key];
      if (v === undefined) continue;
      if (f.secret && (!v || String(v).startsWith('••••'))) continue;
      (merged as any)[f.key] = v || undefined;
    }
    for (const f of p.fields) if (f.required && !merged[f.key]) throw new BadRequestException({ message: tr(`${f.label[0]} দিন`, `${f.label[1]} is required`), field: `creds.${f.key}` });
    all[value.provider] = Object.fromEntries(p.fields.map((f) => [f.key, merged[f.key]]).filter(([, v]) => v));
    await this.ds.getRepository(Setting).save({ key: 'sms', value: { ...value, secret: encryptJson(all) } });
  }

  /** {name} {order} ... বসিয়ে message */
  async render(em: EntityManager, text: string, o: SalesOrder | null) {
    const biz = { ...DEFAULT_SETTINGS.business, ...((await em.findOne(Setting, { where: { key: 'business' } }))?.value ?? {}) };
    const vars: Record<string, string> = { business: biz.name ?? '', business_phone: biz.phone ?? '' };
    if (o) {
      const [{ paid }] = await em.query(`SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END), 0)::float AS paid FROM customer_payment WHERE "orderId" = $1 AND "voidedAt" IS NULL`, [o.id]);
      Object.assign(vars, {
        name: o.customerName ?? '', order: o.code, total: fmt(o.total), paid: fmt(paid), due: fmt(Math.max(o.total - paid, 0)),
        cod: fmt(o.codAmount ?? Math.max(o.total - paid, 0)), courier: o.courier?.name ?? '', tracking: o.trackingCode ?? '',
        link: o.courierMeta?.trackingLink || (o.courier && o.trackingCode && trackingUrl(o.courier.provider, o.trackingCode, o.customerPhone)) || '',
      });
    }
    return text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)).replace(/[ \t]+/g, ' ').trim();
  }

  /**
   * অর্ডারের অবস্থা বদলালে (transaction-এর ভেতরে) SMS সারিতে রাখা। একই অর্ডারে একই ঘটনার SMS একবারই।
   * চালু না থাকলে, ফোন না থাকলে বা message বন্ধ থাকলে কিছু হয় না।
   */
  async queueForStatus(em: EntityManager, orderId: number, status: string) {
    const event = STATUS_EVENT[status];
    if (!event) return;
    const s = await this.settings(em);
    if (!s.enabled || !s.events[event]?.on || !s.events[event].text.trim()) return;
    const o = await em.findOne(SalesOrder, { where: { id: orderId } });
    if (!o || o.channel !== 'online' || !o.customerPhone || !/^01[3-9]\d{8}$/.test(o.customerPhone)) return;
    const dup = await em.query(`SELECT 1 FROM sms_log WHERE "orderId" = $1 AND event = $2 AND status IN ('queued', 'sent') LIMIT 1`, [orderId, event]);
    if (dup.length) return;
    const message = await this.render(em, s.events[event].text, o);
    await em.save(em.create(SmsLog, { order: { id: orderId } as any, phone: o.customerPhone, message, event, status: 'queued', provider: s.provider, parts: smsParts(message).parts }));
    this.kick();
  }

  /** সারিতে নতুন SMS আছে (Vercel-এ request শেষে SmsFlushInterceptor পাঠায়) */
  pending = false;

  /** transaction শেষ হওয়ার একটু পরে পাঠানো শুরু */
  kick() {
    this.pending = true;
    if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL) setTimeout(() => void this.flush(), 800);
  }

  /** সারিতে থাকা SMS পাঠানো; একসাথে দুবার চলে না */
  async flush(limit = 50) {
    if (this.running) return 0;
    this.running = true;
    let n = 0;
    try {
      const s = await this.settings();
      const p = smsProvider(s.provider);
      const creds = this.creds(s);
      for (;;) {
        const row = await this.ds.transaction(async (em) => {
          const [r] = await em.query(`SELECT id FROM sms_log WHERE status = 'queued' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`);
          if (!r) return null;
          const log = await em.findOneOrFail(SmsLog, { where: { id: r.id } });
          // পাঠানোর আগেই "sending" — process মাঝপথে থামলে দুবার যাবে না
          await em.update(SmsLog, log.id, { status: 'sending' });
          return log;
        });
        if (!row) break;
        const res = !s.enabled ? { ok: false, response: '', error: tr('SMS বন্ধ আছে', 'SMS is turned off') }
          : !p ? { ok: false, response: '', error: 'no provider' }
          : await p.send(creds, to880(row.phone), row.message);
        await this.ds.getRepository(SmsLog).update(row.id, { status: res.ok ? 'sent' : 'failed', response: res.response || null, error: res.ok ? null : res.error ?? 'failed', provider: s.provider });
        if (!res.ok) this.log.warn(`SMS #${row.id} failed: ${res.error}`);
        if (++n >= limit) break;
      }
    } catch (e: any) {
      this.log.error(`flush: ${e?.message ?? e}`);
    } finally {
      this.running = false;
    }
    return n;
  }

  /** হাতে পাঠানো (অর্ডার থেকে বা যেকোনো নম্বরে) — সাথে সাথে পাঠায়, ফল ফেরত দেয় */
  async sendNow(d: { phone: string; message: string; orderId?: number | null; event: 'manual' | 'test'; userId: number }) {
    const s = await this.settings();
    if (!s.enabled && d.event !== 'test') throw new BadRequestException(tr('SMS চালু নেই। Settings → SMS থেকে চালু করুন।', 'SMS is turned off. Turn it on in Settings → SMS.'));
    const p = smsProvider(s.provider);
    if (!p) throw new BadRequestException(tr('SMS gateway ঠিক করা নেই', 'No SMS gateway set up'));
    const phone = normalizePhone(d.phone);
    if (!/^01[3-9]\d{8}$/.test(phone)) throw new BadRequestException({ message: tr('ফোন নম্বর ঠিক নেই (01XXXXXXXXX)', 'Invalid phone number (01XXXXXXXXX)'), field: 'phone' });
    let message = d.message.trim();
    if (d.orderId) {
      const o = await this.ds.manager.findOne(SalesOrder, { where: { id: d.orderId } });
      message = await this.render(this.ds.manager, message, o);
    } else message = await this.render(this.ds.manager, message, null);
    if (!message) throw new BadRequestException({ message: tr('Message লিখুন', 'Write a message'), field: 'message' });
    const res = await p.send(this.creds(s), to880(phone), message);
    const log = await this.ds.getRepository(SmsLog).save({
      order: d.orderId ? ({ id: d.orderId } as any) : null, phone, message, event: d.event, status: res.ok ? 'sent' : 'failed',
      provider: s.provider, parts: smsParts(message).parts, response: res.response || null, error: res.ok ? null : res.error ?? 'failed', createdBy: { id: d.userId } as any,
    });
    if (!res.ok) throw new BadRequestException(tr(`SMS যায়নি: ${res.error}`, `SMS not sent: ${res.error}`));
    return { id: log.id, status: 'sent', parts: log.parts };
  }

  /** ব্যর্থ SMS আবার পাঠানো */
  async retry(id: number) {
    const r = await this.ds.getRepository(SmsLog).update({ id, status: 'failed' }, { status: 'queued', error: null });
    if (!r.affected) throw new BadRequestException(tr('শুধু ব্যর্থ SMS আবার পাঠানো যায়', 'Only failed SMS can be retried'));
    await this.flush(5);
    return this.ds.getRepository(SmsLog).findOne({ where: { id }, relations: { order: true } });
  }
}
