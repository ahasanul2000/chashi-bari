import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnApplicationShutdown, ServiceUnavailableException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuthUser } from '../../auth/decorators';
import { decryptJson } from '../../common/crypto';
import { tr } from '../../common/i18n';
import { todayDhaka } from '../../common/money';
import { round2 } from '../../common/validation';
import { CourierAccount, CourierEvent, SalesOrder } from '../../entities';
import { ALL_PERMISSIONS } from '../../permissions';
import { OrdersService } from '../sales/orders.service';
import { adapterFor } from './adapters';
import { AdapterContext, CourierAdapter, CourierApiError, StatusUpdate } from './adapters/types';

/** Courier থেকে আসা status-এ নিজে থেকে অর্ডার বদলানোর সময় "কে করল" */
export const COURIER_BOT: AuthUser = { id: 0, name: 'Courier', username: 'courier-sync', roles: [], isOwner: true, permissions: ALL_PERMISSIONS, warehouseIds: null };

const STATE_LABEL: Record<string, [string, string]> = {
  pending: ['Courier নিয়েছে, এখনো তোলেনি', 'Booked, not picked up yet'], in_transit: ['পথে', 'In transit'], hold: ['আটকে আছে', 'On hold'],
  delivered: ['Delivered', 'Delivered'], partial: ['আংশিক delivered', 'Partly delivered'], returned: ['ফেরত', 'Returned'], cancelled: ['বাতিল', 'Cancelled'], unknown: ['অজানা', 'Unknown'],
};
export const stateLabel = (s: string) => tr(...(STATE_LABEL[s] ?? [s, s]));

export interface SendResult { id: number; code?: string; ok: boolean; trackingCode?: string; consignmentId?: string; error?: string; field?: string }

const errText = (e: any): string => {
  if (e instanceof CourierApiError) return e.message;
  const r = e?.response;
  return typeof r === 'object' && r?.message ? String(r.message) : e?.message ?? String(e);
};

@Injectable()
export class CourierService implements OnApplicationBootstrap, OnApplicationShutdown {
  private log = new Logger('Courier');
  private caches = new Map<number, Map<string, any>>();
  private timer: NodeJS.Timeout | null = null;
  private syncing = false;

  constructor(private ds: DataSource, private orders: OrdersService) {}

  // ───────── account ও adapter ─────────

  onApplicationBootstrap() {
    // Webhook না থাকলে: প্রতি ঘণ্টায় পথে থাকা parcel-এর খোঁজ (COURIER_SYNC_MINUTES=0 দিলে বন্ধ)
    const min = Number(process.env.COURIER_SYNC_MINUTES ?? 60);
    if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL && min > 0) this.timer = setInterval(() => void this.syncAll('poll').catch((e) => this.log.error(e?.message ?? e)), min * 60_000);
  }
  onApplicationShutdown() { if (this.timer) clearInterval(this.timer); }

  async account(id: number, em: EntityManager = this.ds.manager) {
    const c = await em.createQueryBuilder(CourierAccount, 'c').addSelect('c.credentials').addSelect('c.webhookToken').where('c.id = :id', { id }).getOne();
    if (!c) throw new NotFoundException(tr('Courier account পাওয়া যায়নি', 'Courier account not found'));
    return c;
  }

  ctx(c: CourierAccount): AdapterContext {
    if (!this.caches.has(c.id)) this.caches.set(c.id, new Map());
    return { creds: decryptJson<Record<string, any>>(c.credentials) ?? {}, options: c.options ?? {}, webhookToken: c.webhookToken ?? null, cache: this.caches.get(c.id)! };
  }

  /** credential বদলালে পুরনো token ভুলে যাওয়া */
  forget(id: number) { this.caches.delete(id); }

  apiAdapter(c: CourierAccount): CourierAdapter {
    const a = adapterFor(c.provider);
    if (!a) throw new BadRequestException(tr(`"${c.name}"-এর API নেই; হাতে tracking লিখে Ship করুন`, `"${c.name}" has no API; ship by hand with a tracking number`));
    return a;
  }

  async test(id: number) {
    const c = await this.account(id);
    try { return await this.apiAdapter(c).test(this.ctx(c)); }
    catch (e) { throw new BadRequestException(tr(`Courier-এর সাথে যোগাযোগ হলো না: ${errText(e)}`, `Could not connect to the courier: ${errText(e)}`)); }
  }

  async balance(id: number) {
    const c = await this.account(id);
    const a = this.apiAdapter(c);
    if (!a.balance) return { balance: null };
    try { return { balance: await a.balance(this.ctx(c)) }; } catch (e) { return { balance: null, error: errText(e) }; }
  }

  async locations(id: number, level: string, parent: Record<string, any>) {
    const c = await this.account(id);
    const a = this.apiAdapter(c);
    if (!a.locations) return [];
    try { return await a.locations(this.ctx(c), level, parent); }
    catch (e) { throw new BadRequestException(tr(`এলাকার তালিকা আনা গেল না: ${errText(e)}`, `Could not load areas: ${errText(e)}`)); }
  }

  // ───────── parcel পাঠানো ─────────

  /** পাঠানোর আগে: প্রতিটা অর্ডারের COD, ওজন, আগের এলাকা — dialog-এ দেখাতে */
  async prepare(courierId: number, ids: number[]) {
    const c = await this.account(courierId);
    const a = adapterFor(c.provider);
    const rows: any[] = [];
    for (const id of ids) {
      const o = await this.ds.manager.findOne(SalesOrder, { where: { id }, relations: { items: { variant: true } } });
      if (!o) continue;
      const paid = await this.orders.netPaid(this.ds.manager, id);
      rows.push({
        id: o.id, code: o.code, status: o.status, customerName: o.customerName, customerPhone: o.customerPhone, address: o.address, district: o.district,
        cod: round2(Math.max(o.total - paid, 0)), weightGrams: this.weight(o), area: o.customer?.courierAreas?.[c.provider] ?? null,
        alreadySent: !!o.consignmentId, problem: this.problem(o),
      });
    }
    return { courier: { id: c.id, name: c.name, provider: c.provider }, areaLevels: a?.areaLevels ?? [], rows };
  }

  private weight(o: SalesOrder) {
    const g = o.items.reduce((s, i) => s + (i.variant.weightGrams ?? 0) * Number(i.quantity), 0);
    return Math.max(Math.round(g) || 500, 100);
  }

  private problem(o: SalesOrder): string | null {
    if (o.channel !== 'online') return tr('শুধু অনলাইন অর্ডার courier-এ যায়', 'Only online orders go by courier');
    if (o.consignmentId) return tr(`আগেই পাঠানো হয়েছে (${o.trackingCode ?? o.consignmentId})`, `Already sent (${o.trackingCode ?? o.consignmentId})`);
    if (!['pending', 'confirmed', 'packed'].includes(o.status)) return tr('এই অবস্থায় পাঠানো যায় না', 'Cannot be sent in this status');
    if (!o.customerPhone) return tr('Customer-এর ফোন নম্বর নেই', 'Customer phone number missing');
    if (!o.address?.trim()) return tr('ঠিকানা নেই', 'Address missing');
    return null;
  }

  /**
   * Courier-এ parcel তৈরি, তারপর অর্ডার Shipped। প্রতিটা আলাদা: একটার ভুলে বাকিগুলো আটকায় না।
   * আগে courier-এ, পরে database-এ লেখা হয়; database-এ লেখা না গেলে consignment নম্বর ভুলের বার্তায় দেওয়া হয় যাতে হারায় না।
   */
  async send(b: { courierId: number; ids: number[]; areas?: Record<string, Record<string, any> | null>; weights?: Record<string, number>; note?: string | null }, u: AuthUser): Promise<{ done: number; failed: number; results: SendResult[] }> {
    const c = await this.account(b.courierId);
    if (!c.active) throw new BadRequestException(tr('Courier account বন্ধ আছে', 'The courier account is inactive'));
    const a = this.apiAdapter(c);
    const ctx = this.ctx(c);
    const results: SendResult[] = [];
    // একসাথে ৪টা করে (courier-এর rate limit-এর ভেতরে থেকে দ্রুত)
    const queue = [...b.ids];
    const worker = async () => { for (let id = queue.shift(); id !== undefined; id = queue.shift()) await one(id); };
    const one = async (id: number) => {
      let code: string | undefined;
      try {
        const o = await this.ds.manager.findOne(SalesOrder, { where: { id }, relations: { items: { variant: { product: true } } } });
        if (!o || (u.warehouseIds && !u.warehouseIds.includes(o.warehouse.id))) throw new BadRequestException(tr('অর্ডার পাওয়া যায়নি', 'Order not found'));
        code = o.code;
        const p = this.problem(o);
        if (p) throw new BadRequestException(p);
        const area = b.areas?.[String(id)] ?? o.customer?.courierAreas?.[c.provider] ?? null;
        for (const lv of a.areaLevels) if (lv.required && !area?.[lv.key]) throw new BadRequestException({ message: tr(`${lv.label[0]} বাছুন`, `Select ${lv.label[1].toLowerCase()}`), field: 'area' });
        const paid = await this.orders.netPaid(this.ds.manager, id);
        const cod = round2(Math.max(o.total - paid, 0));
        const items = o.items.map((i) => `${i.variant.product.name}${i.variant.name ? ' ' + i.variant.name : ''} x${Number(i.quantity)}`).join(', ');
        const created = await a.create(ctx, {
          invoice: o.code, name: o.customerName || o.customer?.name || 'Customer', phone: o.customerPhone!, address: [o.address, o.district].filter(Boolean).join(', '),
          cod, weightGrams: b.weights?.[String(id)] ?? this.weight(o), itemCount: o.items.reduce((s, i) => s + Number(i.quantity), 0),
          description: items.slice(0, 250), note: b.note ?? o.note ?? null, area,
        });
        try {
          await this.ds.transaction(async (em) => {
            await this.orders.ship(em, id, {
              courierId: c.id, trackingCode: created.trackingCode, courierCharge: created.charge ?? null,
              api: { consignmentId: created.consignmentId, rawStatus: created.rawStatus ?? null, meta: { area, cod, weightGrams: b.weights?.[String(id)] ?? this.weight(o), ...(created.trackingLink ? { trackingLink: created.trackingLink } : {}) } },
            }, u);
            if (o.customer && area) await em.query(`UPDATE customer SET "courierAreas" = "courierAreas" || jsonb_build_object($2::text, $3::jsonb) WHERE id = $1`, [o.customer.id, c.provider, JSON.stringify(area)]);
            await this.recordEvent(em, c, o.id, 'api', { consignmentId: created.consignmentId, trackingCode: created.trackingCode, rawStatus: created.rawStatus ?? 'created', state: 'pending', charge: created.charge ?? null, raw: created.raw }, 'shipped');
          });
        } catch (e) {
          this.log.error(`${o.code}: parcel ${created.consignmentId} তৈরি হয়েছে কিন্তু অর্ডারে লেখা যায়নি: ${errText(e)}`);
          throw new BadRequestException(tr(
            `Courier-এ parcel তৈরি হয়েছে (tracking ${created.trackingCode}) কিন্তু অর্ডারে লেখা যায়নি: ${errText(e)}। হাতে Ship করে এই tracking বসান।`,
            `The parcel was created at the courier (tracking ${created.trackingCode}) but the order could not be updated: ${errText(e)}. Ship it by hand with this tracking number.`));
        }
        results.push({ id, code, ok: true, trackingCode: created.trackingCode, consignmentId: created.consignmentId });
      } catch (e: any) {
        const r = e?.response;
        results.push({ id, code, ok: false, error: e instanceof CourierApiError ? tr(`${c.name}: ${e.message}`, `${c.name}: ${e.message}`) : errText(e), field: typeof r === 'object' ? r.field : undefined });
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, b.ids.length) }, worker));
    results.sort((x, y) => b.ids.indexOf(x.id) - b.ids.indexOf(y.id));
    return { done: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  }

  // ───────── status ─────────

  private async recordEvent(em: EntityManager, c: CourierAccount, orderId: number | null, source: string, u: StatusUpdate & { trackingCode?: string | null }, action: string | null, error?: string | null) {
    const key = [c.id, u.consignmentId ?? u.trackingCode ?? u.invoice, u.rawStatus, u.codCollected ?? '', u.charge ?? '', source === 'api' ? 'api' : ''].join('|');
    const r = await em.createQueryBuilder().insert().into(CourierEvent).values({
      order: orderId ? ({ id: orderId } as any) : null, courier: { id: c.id } as any, source, consignmentId: u.consignmentId ?? null, rawStatus: u.rawStatus ?? null, status: u.state,
      message: u.message ?? null, codAmount: u.codCollected ?? null, charge: u.charge ?? null, action, error: error ?? null, payload: u.raw ?? null, dedupeKey: key.slice(0, 250),
    }).orIgnore().returning('id').execute();
    return (r.raw as any[])[0]?.id as number | undefined;
  }

  private async findOrder(em: EntityManager, c: CourierAccount, u: StatusUpdate) {
    const rows = await em.query(
      `SELECT id FROM sales_order WHERE "courierId" = $1 AND (("consignmentId" IS NOT NULL AND "consignmentId" = $2) OR ("trackingCode" IS NOT NULL AND "trackingCode" = $3) OR code = $4) ORDER BY id DESC LIMIT 1`,
      [c.id, u.consignmentId ?? '', u.trackingCode ?? '', u.invoice ?? '']);
    return rows[0]?.id as number | undefined;
  }

  /**
   * Courier-এর একটা status অর্ডারে বসানো। একই status দুবার এলে (webhook + ঘণ্টার খোঁজ) দ্বিতীয়বার কিছু হয় না।
   * Delivered/Returned হলে অর্ডার নিজে থেকে বদলায়; আংশিক বা অমিল হলে courierAlert দিয়ে মানুষকে দেখতে বলা হয়।
   */
  async apply(c: CourierAccount, u: StatusUpdate, source: 'webhook' | 'poll' | 'manual'): Promise<{ orderId?: number; action: string }> {
    return this.ds.transaction(async (em) => {
      const orderId = await this.findOrder(em, c, u);
      const evId = await this.recordEvent(em, c, orderId ?? null, source, u, null);
      if (!evId) {
        if (orderId) await em.update(SalesOrder, orderId, { courierStatusAt: new Date() });
        return { orderId, action: 'duplicate' };
      }
      if (!orderId) { await em.update(CourierEvent, evId, { action: 'no_order' }); return { action: 'no_order' }; }
      await em.query(`SELECT id FROM sales_order WHERE id = $1 FOR UPDATE`, [orderId]);
      const o = await em.findOneOrFail(SalesOrder, { where: { id: orderId } });
      const label = `${c.name}: ${u.message || stateLabel(u.state)}`;
      await em.update(SalesOrder, orderId, { courierStatus: u.rawStatus, courierMessage: u.message ?? null, courierStatusAt: new Date() });
      let action = 'status';
      let alert: string | null | undefined;
      const date = todayDhaka();
      try {
        if (o.status === 'shipped') {
          if (u.state === 'delivered') {
            await this.orders.deliver(em, orderId, { date, codCollected: u.codCollected ?? null, courierCharge: u.charge ?? null, note: label }, COURIER_BOT);
            action = 'delivered'; alert = null;
          } else if (u.state === 'returned' || u.state === 'cancelled') {
            await this.orders.markReturned(em, orderId, { date, courierCharge: u.charge ?? null, note: label }, COURIER_BOT);
            action = 'returned'; alert = null;
          } else if (u.state === 'partial') {
            alert = tr(`${c.name} আংশিক delivery জানিয়েছে${u.codCollected != null ? ` (আদায় ৳${u.codCollected})` : ''}। কোন পণ্য ফেরত এলো লিখে Delivered করুন।`,
              `${c.name} reports a partial delivery${u.codCollected != null ? ` (collected ৳${u.codCollected})` : ''}. Enter the returned items and mark it delivered.`);
            action = 'alert';
          } else if (u.state === 'hold') {
            alert = tr(`${c.name}: parcel আটকে আছে — ${u.message ?? ''}`, `${c.name}: parcel on hold — ${u.message ?? ''}`);
            action = 'alert';
          } else alert = null;
        } else if (['delivered', 'partial', 'returned'].includes(o.status)) {
          const final = u.state === 'delivered' || u.state === 'partial' ? 'delivered' : u.state === 'returned' || u.state === 'cancelled' ? 'returned' : null;
          const ours = o.status === 'returned' ? 'returned' : 'delivered';
          if (final && final !== ours) {
            alert = tr(`অমিল: অর্ডার "${o.status}" কিন্তু ${c.name} বলছে "${stateLabel(u.state)}"। মিলিয়ে দেখুন।`, `Mismatch: the order is "${o.status}" but ${c.name} says "${stateLabel(u.state)}". Please check.`);
            action = 'alert';
          } else if (final && u.charge != null && u.charge !== o.courierCharge && !(await this.settled(em, orderId))) {
            // পরে courier আসল charge জানালে (payout-এর আগে) ঠিক করা
            await em.update(SalesOrder, orderId, { courierCharge: u.charge });
            action = 'charge';
          }
        }
      } catch (e) {
        alert = tr(`${c.name} "${stateLabel(u.state)}" জানিয়েছে কিন্তু নিজে থেকে বসানো গেল না: ${errText(e)}`, `${c.name} reported "${stateLabel(u.state)}" but it could not be applied: ${errText(e)}`);
        action = 'error';
      }
      if (alert !== undefined) await em.update(SalesOrder, orderId, { courierAlert: alert });
      await em.update(CourierEvent, evId, { action });
      return { orderId, action };
    });
  }

  private async settled(em: EntityManager, orderId: number) {
    const r = await em.query(`SELECT 1 FROM courier_payout_item i JOIN courier_payout p ON p.id = i."payoutId" WHERE i."orderId" = $1 AND p."voidedAt" IS NULL LIMIT 1`, [orderId]);
    return r.length > 0;
  }

  /** একটা অর্ডারের status এখনই আনা */
  async refresh(orderId: number, u: AuthUser) {
    const o = await this.ds.manager.findOne(SalesOrder, { where: { id: orderId } });
    if (!o || (u.warehouseIds && !u.warehouseIds.includes(o.warehouse.id))) throw new NotFoundException(tr('অর্ডার পাওয়া যায়নি', 'Order not found'));
    if (!o.courier || !(o.consignmentId || o.trackingCode)) throw new BadRequestException(tr('এই অর্ডার courier-এ পাঠানো হয়নি', 'This order has not been sent to a courier'));
    const c = await this.account(o.courier.id);
    const a = this.apiAdapter(c);
    let upd: StatusUpdate;
    try { upd = await a.status(this.ctx(c), { consignmentId: o.consignmentId ?? o.trackingCode!, trackingCode: o.trackingCode, invoice: o.code }); }
    catch (e) { throw new BadRequestException(tr(`Status আনা গেল না: ${errText(e)}`, `Could not fetch the status: ${errText(e)}`)); }
    const r = await this.apply(c, { ...upd, consignmentId: upd.consignmentId ?? o.consignmentId, trackingCode: upd.trackingCode ?? o.trackingCode, invoice: o.code }, 'manual');
    const after = await this.ds.manager.findOneOrFail(SalesOrder, { where: { id: orderId } });
    return { action: r.action, status: after.status, courierStatus: after.courierStatus, courierMessage: after.courierMessage, courierAlert: after.courierAlert, state: upd.state };
  }

  /**
   * পথে থাকা সব parcel-এর খোঁজ (প্রতি ঘণ্টায় বা হাতে)। একসাথে দুবার চলে না।
   * courierId দিলে শুধু সেই account।
   */
  async syncAll(source: 'poll' | 'manual', courierId?: number) {
    if (this.syncing) return { checked: 0, changed: 0, errors: 0, busy: true };
    this.syncing = true;
    let checked = 0, changed = 0, errors = 0;
    try {
      const accounts = await this.ds.getRepository(CourierAccount).find({ where: { active: true, ...(courierId ? { id: courierId } : {}) } });
      for (const acc of accounts) {
        const a = adapterFor(acc.provider);
        if (!a) continue;
        const c = await this.account(acc.id);
        const ctx = this.ctx(c);
        const rows: { id: number; code: string; consignmentId: string | null; trackingCode: string | null }[] = await this.ds.query(
          `SELECT id, code, "consignmentId", "trackingCode" FROM sales_order WHERE "courierId" = $1 AND status = 'shipped' AND ("consignmentId" IS NOT NULL OR "trackingCode" IS NOT NULL)
           ORDER BY "courierStatusAt" NULLS FIRST, id LIMIT 500`, [c.id]);
        for (const r of rows) {
          checked++;
          try {
            const upd = await a.status(ctx, { consignmentId: r.consignmentId ?? r.trackingCode!, trackingCode: r.trackingCode, invoice: r.code });
            const res = await this.apply(c, { ...upd, consignmentId: upd.consignmentId ?? r.consignmentId, trackingCode: upd.trackingCode ?? r.trackingCode, invoice: r.code }, source === 'poll' ? 'poll' : 'manual');
            if (!['duplicate', 'status'].includes(res.action)) changed++;
          } catch (e) {
            errors++;
            this.log.warn(`${c.name} ${r.code}: ${errText(e)}`);
          }
          await new Promise((res) => setTimeout(res, Number(process.env.COURIER_SYNC_GAP_MS ?? 250)));
        }
        await this.ds.getRepository(CourierAccount).update(c.id, { lastSyncAt: new Date() });
      }
    } finally {
      this.syncing = false;
    }
    return { checked, changed, errors };
  }

  /** Courier webhook: token দিয়ে account চেনা, adapter body পড়ে update দেয় */
  async webhook(token: string, headers: Record<string, string | undefined>, body: any) {
    const c = await this.ds.getRepository(CourierAccount).createQueryBuilder('c').addSelect('c.credentials').addSelect('c.webhookToken').where('c.webhookToken = :t', { t: token }).getOne();
    if (!c || !token) throw new NotFoundException();
    const a = adapterFor(c.provider);
    if (!a?.webhook) throw new NotFoundException();
    const res = a.webhook(this.ctx(c), headers, body);
    let failed = false;
    for (const u of res.updates) {
      try { await this.apply(c, u, 'webhook'); } catch (e) { failed = true; this.log.warn(`webhook ${c.name}: ${errText(e)}`); }
    }
    // বসানো যায়নি (যেমন database সাময়িক বন্ধ): 5xx দিলে courier আবার পাঠায়। Transaction ফিরে গেছে, তাই দুবার হিসাব হয় না
    if (failed) throw new ServiceUnavailableException();
    return res;
  }

  // ───────── courier-এর payment (payout মেলানো) ─────────

  async payments(id: number) {
    const c = await this.account(id);
    const a = this.apiAdapter(c);
    if (!a.payments) return { supported: false, rows: [] };
    try { return { supported: true, rows: await a.payments(this.ctx(c)) }; }
    catch (e) { throw new BadRequestException(tr(`Courier-এর payment তালিকা আনা গেল না: ${errText(e)}`, `Could not load courier payments: ${errText(e)}`)); }
  }

  /** একটা courier payment-এর parcel-গুলো আমাদের অর্ডারের সাথে মেলানো */
  async paymentLines(id: number, paymentId: string) {
    const c = await this.account(id);
    const a = this.apiAdapter(c);
    if (!a.paymentLines) throw new BadRequestException(tr('এই courier-এ চলে না', 'Not supported for this courier'));
    let lines;
    try { lines = await a.paymentLines(this.ctx(c), paymentId); }
    catch (e) { throw new BadRequestException(tr(`Payment-এর বিস্তারিত আনা গেল না: ${errText(e)}`, `Could not load the payment details: ${errText(e)}`)); }
    return this.match(c.id, lines.map((l) => ({ ...l })));
  }

  /** Courier-এর হিসাবের লাইন (consignment/tracking/invoice) → আমাদের অর্ডার, payout-এ ধরা আছে কি না */
  async match(courierId: number, lines: { consignmentId?: string | null; trackingCode?: string | null; invoice?: string | null; cod?: number; charge?: number; amount?: number }[]) {
    const keys = [...new Set(lines.flatMap((l) => [l.consignmentId, l.trackingCode, l.invoice]).filter((x): x is string => !!x).map(String))];
    const orders: any[] = keys.length ? await this.ds.query(
      `SELECT o.id, o.code, o.status, o."consignmentId", o."trackingCode", o."customerName",
              EXISTS (SELECT 1 FROM courier_payout_item i JOIN courier_payout p ON p.id = i."payoutId" WHERE i."orderId" = o.id AND p."voidedAt" IS NULL) AS settled
       FROM sales_order o WHERE o."courierId" = $1 AND (o."consignmentId" = ANY($2) OR o."trackingCode" = ANY($2) OR o.code = ANY($2))`, [courierId, keys]) : [];
    return lines.map((l) => {
      const o = orders.find((x) => [l.consignmentId, l.trackingCode, l.invoice].some((k) => k && (x.consignmentId === String(k) || x.trackingCode === String(k) || x.code === String(k))));
      return { ...l, order: o ? { id: o.id, code: o.code, status: o.status, customerName: o.customerName, settled: o.settled } : null };
    });
  }
}

