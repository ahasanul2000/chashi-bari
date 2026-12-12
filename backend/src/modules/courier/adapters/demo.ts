import { CourierAdapter, Location, ParcelState } from './types';

/**
 * Demo mode (COURIER_DEMO=1): আসল courier-এ কিছু যায় না। Parcel app-এর ভেতরেই "তৈরি" হয়,
 * আর সময়ের সাথে নিজে এগোয়: ১ মিনিট booked → ৩ মিনিট পর্যন্ত পথে → তারপর delivered।
 * (Consignment নম্বরে তৈরির সময় লেখা থাকে, তাই database বা memory লাগে না — serverless-এও চলে।)
 */
const DHAKA_ZONES = ['Mirpur', 'Uttara', 'Dhanmondi', 'Mohammadpur', 'Gulshan', 'Badda'];
const CITIES = ['Dhaka', 'Chattogram', 'Bogura', 'Rajshahi', 'Sylhet', 'Khulna'];
const PREFIX: Record<string, string> = { steadfast: 'SF', pathao: 'DP', redx: 'RX' };
const CHARGE: Record<string, number> = { steadfast: 60, pathao: 80, redx: 70 };
const RAW: Record<ParcelState, string> = { pending: 'Booked', in_transit: 'In transit', hold: 'On hold', delivered: 'Delivered', partial: 'Partly delivered', returned: 'Returned', cancelled: 'Cancelled', unknown: 'Unknown' };

export function demoAdapter(real: CourierAdapter): CourierAdapter {
  const p = PREFIX[real.key] ?? 'DM';
  return {
    key: real.key,
    areaLevels: real.areaLevels,
    trackingUrl: real.trackingUrl,
    async test() { return { ok: true, balance: real.key === 'steadfast' ? 12450 : null, info: 'Demo mode' }; },
    ...(real.balance ? { async balance() { return 12450; } } : {}),
    async locations(_ctx, level, parent) {
      let rows: Location[] = [];
      if (level === 'city') rows = CITIES.map((n, i) => ({ id: i + 1, name: n }));
      else if (level === 'zone') rows = (Number(parent?.city?.id) === 1 ? DHAKA_ZONES : ['Sadar', 'Town']).map((n, i) => ({ id: Number(parent?.city?.id ?? 0) * 100 + i + 1, name: n }));
      else if (level === 'area' && real.key === 'redx') rows = [...DHAKA_ZONES.map((z) => `${z}(Dhaka)`), ...CITIES.slice(1).map((c) => `${c} Sadar`)].map((n, i) => ({ id: i + 1, name: n }));
      else if (level === 'area') rows = ['Block A', 'Block B', 'Sector 1'].map((n, i) => ({ id: Number(parent?.zone?.id ?? 0) * 10 + i + 1, name: n }));
      return rows;
    },
    async create(_ctx, x) {
      const t = Date.now();
      const id = `${p}${t.toString(36).toUpperCase()}`;
      return { consignmentId: id, trackingCode: id, charge: CHARGE[real.key] ?? 60, rawStatus: RAW.pending, raw: { demo: true, cod: x.cod } };
    },
    async status(_ctx, ref) {
      const born = parseInt(ref.consignmentId.slice(p.length), 36);
      const age = Number.isFinite(born) ? Date.now() - born : 0;
      const state: ParcelState = age < 60_000 ? 'pending' : age < 180_000 ? 'in_transit' : 'delivered';
      return { consignmentId: ref.consignmentId, rawStatus: RAW[state], state, message: `${RAW[state]} (demo)`, charge: state === 'delivered' ? CHARGE[real.key] ?? 60 : null };
    },
    webhook: real.webhook,
  };
}
