import { CourierAdapter, CourierApiError, http, num, ParcelState, str, StatusUpdate } from './types';

/**
 * Steadfast (packzy) — https://portal.packzy.com/api/v1
 * Header: Api-Key, Secret-Key। Sandbox নেই।
 */
const base = () => (process.env.STEADFAST_BASE_URL || 'https://portal.packzy.com/api/v1').replace(/\/$/, '');
const headers = (c: Record<string, any>) => ({ 'Api-Key': c.apiKey ?? '', 'Secret-Key': c.secretKey ?? '' });

export function steadfastState(raw: string): ParcelState {
  const s = raw.toLowerCase().trim();
  if (s === 'delivered') return 'delivered';
  if (s === 'partial_delivered' || s.startsWith('partial_delivered_return')) return 'partial';
  if (s === 'cancelled' || s.startsWith('cancelled_return')) return 'cancelled';
  if (s === 'hold' || s === 'exceptional') return 'hold';
  if (s === 'in_review') return 'pending';
  if (s === 'unknown' || s === 'unknown_approval_pending') return 'unknown';
  // pending (পথে) এবং *_approval_pending (courier-এর অনুমোদনের অপেক্ষা) — এখনো শেষ নয়
  return 'in_transit';
}

/** Courier-এর নিজের ভাষার (ইংরেজি) বার্তা — courier-এর দেওয়া তথ্য, তাই অনুবাদ হয় না */
const MSG: Record<string, string> = {
  in_review: 'In review', pending: 'In transit', hold: 'On hold', exceptional: 'Exception',
  delivered_approval_pending: 'Delivered (awaiting Steadfast approval)', partial_delivered_approval_pending: 'Partly delivered (awaiting approval)',
  cancelled_approval_pending: 'Cancelled (awaiting approval)', delivered: 'Delivered', partial_delivered: 'Partly delivered', cancelled: 'Cancelled / returning',
}

export const steadfast: CourierAdapter = {
  key: 'steadfast',
  areaLevels: [],

  async test(ctx) {
    const balance = await this.balance!(ctx);
    return { ok: true, balance };
  },

  async balance(ctx) {
    const r = await http(`${base()}/get_balance`, { headers: headers(ctx.creds) });
    return num(r?.current_balance);
  },

  async create(ctx, p) {
    const r = await http(`${base()}/create_order`, {
      method: 'POST', headers: headers(ctx.creds),
      body: {
        invoice: p.invoice, recipient_name: p.name, recipient_phone: p.phone, recipient_address: p.address.slice(0, 250),
        cod_amount: p.cod, note: p.note ?? undefined, item_description: p.description, total_lot: p.itemCount,
      },
    });
    const c = r?.consignment;
    if (!c?.consignment_id) throw new CourierApiError(r?.message || 'Steadfast: consignment পাওয়া যায়নি', undefined, r);
    const link = str(c.tracking_link);
    return { consignmentId: String(c.consignment_id), trackingCode: String(c.tracking_code ?? c.consignment_id), trackingLink: link && /^https:\/\//i.test(link) ? link : null, rawStatus: str(c.status), charge: null, raw: r };
  },

  async status(ctx, ref) {
    const r = await http(`${base()}/status_by_cid/${encodeURIComponent(ref.consignmentId)}`, { headers: headers(ctx.creds) });
    const raw = String(r?.delivery_status ?? 'unknown');
    return { consignmentId: ref.consignmentId, rawStatus: raw, state: steadfastState(raw), message: MSG[raw] ?? raw, raw: r };
  },

  /** Steadfast panel-এ callback URL ও token দিতে হয়; URL-এর token-ই আসল যাচাই */
  webhook(_ctx, _h, b) {
    const updates: StatusUpdate[] = [];
    const type = String(b?.notification_type ?? '').toLowerCase();
    // শুধু delivery_status-ই parcel-এর অবস্থা। cancel_request, consignment_update ইত্যাদিতেও status থাকতে পারে, কিন্তু সেটা অনুরোধের অবস্থা
    if (b?.consignment_id && b?.status && (type === 'delivery_status' || !type)) {
      const raw = String(b.status ?? '').toLowerCase();
      updates.push({
        consignmentId: String(b.consignment_id), invoice: str(b.invoice), rawStatus: raw, state: steadfastState(raw),
        message: str(b.tracking_message) ?? MSG[raw] ?? raw, codCollected: ['delivered', 'partial_delivered'].includes(raw) ? num(b.cod_amount) : null,
        charge: num(b.delivery_charge), at: str(b.updated_at), raw: b,
      });
    }
    // বাকি event (tracking_update, payment_request…) অবস্থা বদলায় না, তাই রাখা হয় না; উত্তর 200
    return { updates, status: 200, body: { status: 'success', message: 'Webhook received' } };
  },

  async payments(ctx) {
    const r = await http(`${base()}/payments?page=1`, { headers: headers(ctx.creds) });
    const list: any[] = Array.isArray(r?.data) ? r.data : Array.isArray(r?.payments) ? r.payments : Array.isArray(r?.data?.data) ? r.data.data : [];
    return list.map((x) => ({ id: String(x.payment_id ?? x.id), date: str(x.paid_at ?? x.created_at), amount: num(x.amount ?? x.total) ?? 0, count: num(x.paid_bills ?? x.consignments_count), raw: x }));
  },

  async paymentLines(ctx, id) {
    const r = await http(`${base()}/payments/${encodeURIComponent(id)}`, { headers: headers(ctx.creds) });
    const p = r?.payment ?? r?.data ?? r;
    const list: any[] = p?.consignments ?? p?.orders ?? r?.consignments ?? r?.data?.consignments ?? [];
    return list.map((x) => {
      const cod = num(x.cod_amount ?? x.collected_amount) ?? 0, charge = num(x.delivery_charge ?? x.charge) ?? 0;
      return { consignmentId: str(x.consignment_id), trackingCode: str(x.tracking_code), invoice: str(x.invoice), cod, charge, amount: num(x.amount ?? x.payable) ?? cod - charge };
    });
  },
};
