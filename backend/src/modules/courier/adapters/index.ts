import { pathao } from './pathao';
import { redx } from './redx';
import { steadfast } from './steadfast';
import { CourierAdapter } from './types';
import { demoAdapter } from './demo';

/** API আছে এমন courier। "manual" বা অজানা হলে null: হাতে tracking */
const ADAPTERS: Record<string, CourierAdapter> = { steadfast, pathao, redx };

const DEMO = Object.fromEntries(Object.entries(ADAPTERS).map(([k, a]) => [k, demoAdapter(a)]));

/** COURIER_DEMO=1 হলে আসল courier-এর বদলে demo (client-কে দেখানোর জন্য) */
export const adapterFor = (provider: string): CourierAdapter | null => (process.env.COURIER_DEMO === '1' ? DEMO : ADAPTERS)[provider] ?? null;

export function trackingUrl(provider: string, code: string, phone?: string | null) {
  return adapterFor(provider)?.trackingUrl?.(code, phone) ?? null;
}
