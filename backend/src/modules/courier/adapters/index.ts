import { pathao } from './pathao';
import { redx } from './redx';
import { steadfast } from './steadfast';
import { CourierAdapter } from './types';

/** API আছে এমন courier। "manual" বা অজানা হলে null: হাতে tracking */
const ADAPTERS: Record<string, CourierAdapter> = { steadfast, pathao, redx };

export const adapterFor = (provider: string): CourierAdapter | null => ADAPTERS[provider] ?? null;

export function trackingUrl(provider: string, code: string, phone?: string | null) {
  return adapterFor(provider)?.trackingUrl?.(code, phone) ?? null;
}
