import { AdapterContext, CourierAdapter, CourierApiError, http, num, ParcelState, str, StatusUpdate } from './types';

/**
 * Pathao — https://api-hermes.pathao.com/aladdin/api/v1 (sandbox: courier-api-sandbox.pathao.com)
 * OAuth: client id/secret + merchant email/password → ৫ দিনের access token (memory-তে রাখা)।
 */
const base = (ctx: AdapterContext) =>
  (process.env.PATHAO_BASE_URL || (ctx.options.sandbox ? 'https://courier-api-sandbox.pathao.com' : 'https://api-hermes.pathao.com')).replace(/\/$/, '') + '/aladdin/api/v1';

/** Pathao-র নিয়ম: webhook-এর উত্তরে এই header ফেরত দিতে হয় (সব merchant-এর জন্য একই) */
export const PATHAO_INTEGRATION_SECRET = 'f3992ecc-59da-4cbe-a049-a13da2018d51';

async function token(ctx: AdapterContext, force = false): Promise<string> {
  const t = ctx.cache.get('pathao.token');
  if (!force && t && t.exp > Date.now() + 60_000) return t.access;
  const c = ctx.creds;
  const body = t?.refresh && !force
    ? { client_id: c.clientId, client_secret: c.clientSecret, grant_type: 'refresh_token', refresh_token: t.refresh }
    : { client_id: c.clientId, client_secret: c.clientSecret, grant_type: 'password', username: c.username, password: c.password };
  let r: any;
  try { r = await http(`${base(ctx)}/issue-token`, { method: 'POST', body }); }
  catch (e) { if (t?.refresh && !force) return token(ctx, true); throw e; }
  if (!r?.access_token) throw new CourierApiError('Pathao: token পাওয়া যায়নি — credential দেখুন', undefined, r);
  ctx.cache.set('pathao.token', { access: r.access_token, refresh: r.refresh_token, exp: Date.now() + Number(r.expires_in ?? 3600) * 1000 });
  return r.access_token;
}

async function call(ctx: AdapterContext, path: string, init: { method?: string; body?: any } = {}) {
  const go = async (force: boolean) => http(`${base(ctx)}${path}`, { ...init, headers: { Authorization: `Bearer ${await token(ctx, force)}` } });
  try { return await go(false); }
  catch (e) { if (e instanceof CourierApiError && e.status === 401) return go(true); throw e; }
}

const slug = (s: string) => s.toLowerCase().trim().replace(/^order\./, '').replace(/[\s_]+/g, '-');
export function pathaoState(raw: string): ParcelState {
  const s = slug(raw);
  if (s === 'delivered') return 'delivered';
  if (s === 'partial-delivery' || s === 'partial-delivered') return 'partial';
  if (['returned', 'return', 'returned-to-merchant', 'paid-return'].includes(s)) return 'returned';
  if (['pickup-cancelled', 'cancelled', 'cancel'].includes(s)) return 'cancelled';
  if (['on-hold', 'hold', 'delivery-failed', 'pickup-failed'].includes(s)) return 'hold';
  if (['pending', 'order-created', 'created', 'pickup-requested', 'assigned-for-pickup', 'updated'].includes(s)) return 'pending';
  if (['paid', 'exchanged', 'return-id-created', 'return-in-transit', 'webhook-integration'].includes(s)) return 'unknown';
  return 'in_transit';
}

const list = (r: any): any[] => r?.data?.data ?? r?.data ?? [];

export const pathao: CourierAdapter = {
  key: 'pathao',
  // Pathao ঠিকানা থেকে এলাকা নিজে বুঝে নেয়; বাছলে আরও নিশ্চিত
  areaLevels: [
    { key: 'city', label: ['শহর', 'City'], required: false },
    { key: 'zone', label: ['Zone', 'Zone'], required: false, parent: 'city' },
    { key: 'area', label: ['এলাকা', 'Area'], required: false, parent: 'zone' },
  ],
  trackingUrl: (code, phone) => `https://merchant.pathao.com/tracking?consignment_id=${encodeURIComponent(code)}${phone ? `&phone=${encodeURIComponent(phone)}` : ''}`,

  async test(ctx) {
    await token(ctx, true);
    const stores = list(await call(ctx, '/stores'));
    const st = stores.find((s) => String(s.store_id) === String(ctx.creds.storeId));
    if (ctx.creds.storeId && !st) throw new CourierApiError(`Store ID ${ctx.creds.storeId} পাওয়া যায়নি। আপনার store: ${stores.map((s) => `${s.store_id} (${s.store_name})`).join(', ') || '—'}`);
    return { ok: true, info: st ? st.store_name : null };
  },

  async locations(ctx, level, parent) {
    const key = `pathao.loc.${level}.${parent?.city?.id ?? ''}.${parent?.zone?.id ?? ''}`;
    const hit = ctx.cache.get(key);
    if (hit && hit.exp > Date.now()) return hit.rows;
    let rows: { id: number; name: string; extra?: any }[] = [];
    if (level === 'city') rows = list(await call(ctx, '/city-list')).map((x) => ({ id: x.city_id, name: x.city_name }));
    else if (level === 'zone' && parent?.city?.id) rows = list(await call(ctx, `/cities/${parent.city.id}/zone-list`)).map((x) => ({ id: x.zone_id, name: x.zone_name }));
    else if (level === 'area' && parent?.zone?.id) rows = list(await call(ctx, `/zones/${parent.zone.id}/area-list`)).map((x) => ({ id: x.area_id, name: x.area_name, extra: { homeDelivery: x.home_delivery_available } }));
    ctx.cache.set(key, { rows, exp: Date.now() + 24 * 3600_000 });
    return rows;
  },

  async create(ctx, p) {
    if (!ctx.creds.storeId) throw new CourierApiError('Pathao Store ID দেওয়া নেই (Settings → Courier)');
    const body: Record<string, any> = {
      store_id: Number(ctx.creds.storeId), merchant_order_id: p.invoice,
      recipient_name: p.name.slice(0, 100).padEnd(3, '.'), recipient_phone: p.phone, recipient_address: p.address.slice(0, 220),
      delivery_type: Number(ctx.options.deliveryType ?? 48), item_type: Number(ctx.options.itemType ?? 2),
      item_quantity: Math.max(1, Math.round(p.itemCount)), item_weight: Math.min(10, Math.max(0.5, Math.round(p.weightGrams / 100) / 10)),
      amount_to_collect: Math.round(p.cod), item_description: p.description.slice(0, 250),
    };
    if (p.note) body.special_instruction = p.note.slice(0, 250);
    // না বাছলে key-ই পাঠানো হয় না (null পাঠালে Pathao ভুল ধরে)
    if (p.area?.city?.id) body.recipient_city = Number(p.area.city.id);
    if (p.area?.zone?.id) body.recipient_zone = Number(p.area.zone.id);
    if (p.area?.area?.id) body.recipient_area = Number(p.area.area.id);
    const r = await call(ctx, '/orders', { method: 'POST', body });
    const d = r?.data;
    if (!d?.consignment_id) throw new CourierApiError(r?.message || 'Pathao: consignment পাওয়া যায়নি', undefined, r);
    return { consignmentId: String(d.consignment_id), trackingCode: String(d.consignment_id), rawStatus: str(d.order_status), charge: num(d.delivery_fee), raw: r };
  },

  async status(ctx, ref) {
    const r = await call(ctx, `/orders/${encodeURIComponent(ref.consignmentId)}/info`);
    const d = r?.data ?? {};
    const raw = String(d.order_status_slug ?? d.order_status ?? 'unknown');
    return { consignmentId: ref.consignmentId, invoice: str(d.merchant_order_id), rawStatus: raw, state: pathaoState(raw), message: str(d.order_status) ?? raw, raw: r };
  },

  /** Pathao panel-এ "Webhook secret" হিসেবে আমাদের token দিতে বলা হয়; X-PATHAO-Signature-এ সেটা আসে */
  webhook(ctx, h, b) {
    const reply = { status: 202, headers: { 'X-Pathao-Merchant-Webhook-Integration-Secret': PATHAO_INTEGRATION_SECRET }, body: { status: 'ok' } };
    const sig = h['x-pathao-signature'];
    if (sig && ctx.webhookToken && sig !== ctx.webhookToken) throw new CourierApiError('bad signature', 401);
    const ev = String(b?.event ?? '');
    if (!b?.consignment_id || !ev || ev === 'webhook_integration' || ev.startsWith('store.')) return { ...reply, updates: [] };
    const raw = ev.replace(/^order\./, '');
    const u: StatusUpdate = {
      consignmentId: String(b.consignment_id), invoice: str(b.merchant_order_id), rawStatus: raw, state: pathaoState(raw),
      message: [raw.replace(/-/g, ' '), str(b.reason)].filter(Boolean).join(' — '),
      codCollected: raw === 'delivered' || raw === 'partial-delivery' ? num(b.collected_amount) : null, charge: num(b.delivery_fee), at: str(b.updated_at ?? b.timestamp), raw: b,
    };
    return { ...reply, updates: [u] };
  },
};
