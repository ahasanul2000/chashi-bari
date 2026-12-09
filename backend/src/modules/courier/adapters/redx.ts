import { AdapterContext, CourierAdapter, CourierApiError, http, num, ParcelState, str, StatusUpdate } from './types';

/**
 * RedX — https://openapi.redx.com.bd/v1.0.0-beta (sandbox: sandbox.redx.com.bd)
 * Header: API-ACCESS-TOKEN: Bearer <token>। এলাকা (delivery_area_id) বাছতেই হয়।
 */
const base = (ctx: AdapterContext) =>
  (process.env.REDX_BASE_URL || (ctx.options.sandbox ? 'https://sandbox.redx.com.bd/v1.0.0-beta' : 'https://openapi.redx.com.bd/v1.0.0-beta')).replace(/\/$/, '');
const headers = (ctx: AdapterContext) => {
  const t = String(ctx.creds.apiToken ?? '').trim();
  return { 'API-ACCESS-TOKEN': /^bearer /i.test(t) ? t : `Bearer ${t}` };
};

export function redxState(raw: string, deliveryType?: string | null): ParcelState {
  const s = raw.toLowerCase().trim();
  if (s === 'delivered') return deliveryType === 'partial-delivery' ? 'partial' : 'delivered';
  if (s === 'returned') return 'returned';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  if (s === 'agent-hold' || s === 'hold') return 'hold';
  if (s === 'pickup-pending' || s === 'pending' || s === 'created') return 'pending';
  return 'in_transit';
}

export const redx: CourierAdapter = {
  key: 'redx',
  areaLevels: [{ key: 'area', label: ['RedX এলাকা', 'RedX area'], required: true }],
  trackingUrl: (code) => `https://redx.com.bd/track-parcel/?trackingId=${encodeURIComponent(code)}`,

  async test(ctx) {
    const r = await http(`${base(ctx)}/areas?district_name=Dhaka`, { headers: headers(ctx) });
    return { ok: true, info: `${(r?.areas ?? []).length} areas` };
  },

  async locations(ctx, level) {
    if (level !== 'area') return [];
    const hit = ctx.cache.get('redx.areas');
    if (hit && hit.exp > Date.now()) return hit.rows;
    const r = await http(`${base(ctx)}/areas`, { headers: headers(ctx) });
    const rows = (r?.areas ?? []).map((a: any) => ({ id: a.id, name: a.name, extra: { postCode: a.post_code, district: a.district_name ?? a.division_name ?? null } }));
    ctx.cache.set('redx.areas', { rows, exp: Date.now() + 24 * 3600_000 });
    return rows;
  },

  async create(ctx, p) {
    if (!p.area?.area?.id) throw new CourierApiError('RedX এলাকা বাছুন');
    const body: Record<string, any> = {
      customer_name: p.name, customer_phone: p.phone, delivery_area: p.area.area.name, delivery_area_id: Number(p.area.area.id),
      customer_address: p.address.slice(0, 250), merchant_invoice_id: p.invoice, cash_collection_amount: String(Math.round(p.cod)),
      parcel_weight: Math.max(1, Math.round(p.weightGrams)), value: String(Math.round(p.cod)), instruction: p.note ?? '',
      parcel_details_json: [{ name: p.description.slice(0, 100), category: 'food', value: Math.round(p.cod) }],
    };
    if (ctx.options.pickupStoreId) body.pickup_store_id = Number(ctx.options.pickupStoreId);
    const r = await http(`${base(ctx)}/parcel`, { method: 'POST', headers: headers(ctx), body });
    if (!r?.tracking_id) throw new CourierApiError(r?.message || 'RedX: tracking id পাওয়া যায়নি', undefined, r);
    return { consignmentId: String(r.tracking_id), trackingCode: String(r.tracking_id), rawStatus: 'pickup-pending', charge: null, raw: r };
  },

  async status(ctx, ref) {
    const r = await http(`${base(ctx)}/parcel/info/${encodeURIComponent(ref.consignmentId)}`, { headers: headers(ctx) });
    const p = r?.parcel ?? {};
    const raw = String(p.status ?? 'unknown');
    const state = redxState(raw, p.delivery_type);
    return {
      consignmentId: ref.consignmentId, invoice: str(p.merchant_invoice_id), rawStatus: raw, state, message: raw.replace(/-/g, ' '),
      charge: num(p.charge), codCollected: state === 'delivered' ? num(p.cash_collection_amount) : null, raw: r,
    };
  },

  /** RedX webhook-এ সই নেই; URL-এর গোপন token-ই যাচাই */
  webhook(_ctx, _h, b) {
    if (!b?.tracking_number || !b?.status) return { updates: [], status: 200, body: { status: 'ok' } };
    const raw = String(b.status);
    const u: StatusUpdate = {
      consignmentId: String(b.tracking_number), invoice: str(b.invoice_number), rawStatus: b.delivery_type ? `${raw}:${b.delivery_type}` : raw,
      state: redxState(raw, b.delivery_type), message: str(b.message_en) ?? str(b.message_bn) ?? raw, at: str(b.timestamp), raw: b,
    };
    return { updates: [u], status: 200, body: { status: 'ok' } };
  },
};
