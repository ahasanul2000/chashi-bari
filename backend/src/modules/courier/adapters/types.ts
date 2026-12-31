/**
 * প্রতিটা courier-এর জন্য একটা adapter। নতুন courier যোগ করতে: এই interface মেনে একটা file, তারপর index.ts-এ নাম লিখুন।
 * Adapter শুধু courier-এর API-র সাথে কথা বলে; আমাদের database-এ কিছু লেখে না।
 */

/** আমাদের ভাষায় parcel-এর অবস্থা */
export type ParcelState = 'pending' | 'in_transit' | 'hold' | 'delivered' | 'partial' | 'returned' | 'cancelled' | 'unknown';

export interface ParcelInput {
  /** আমাদের অর্ডার নম্বর (HG-2612-0001) — courier-এর কাছে invoice/merchant order id */
  invoice: string;
  name: string;
  phone: string;
  address: string;
  /** courier-কে কত আদায় করতে বলা হলো */
  cod: number;
  /** গ্রামে মোট ওজন */
  weightGrams: number;
  itemCount: number;
  description: string;
  note?: string | null;
  /** Pathao city/zone/area, RedX area ইত্যাদি — locations() থেকে বেছে নেওয়া */
  area?: Record<string, any> | null;
}

export interface ParcelCreated {
  consignmentId: string;
  trackingCode: string;
  /** courier-এর দেওয়া customer-এর tracking পাতা (Steadfast: প্রতিটা parcel-এর আলাদা গোপন link, code থেকে বানানো যায় না) */
  trackingLink?: string | null;
  /** courier-এর বলা delivery charge, জানা থাকলে */
  charge?: number | null;
  rawStatus?: string | null;
  raw?: any;
}

export interface StatusUpdate {
  consignmentId?: string | null;
  trackingCode?: string | null;
  invoice?: string | null;
  rawStatus: string;
  state: ParcelState;
  message?: string | null;
  /** courier আসলে কত আদায় করল (delivered/partial হলে) */
  codCollected?: number | null;
  /** courier-এর কাটা delivery charge */
  charge?: number | null;
  /** courier-এর পাঠানো সময় */
  at?: string | null;
  raw?: any;
}

export interface Location { id: number | string; name: string; extra?: Record<string, any> }

export interface CourierPaymentSummary { id: string; date: string | null; amount: number; count?: number | null; raw?: any }
export interface CourierPaymentLine { consignmentId?: string | null; trackingCode?: string | null; invoice?: string | null; cod: number; charge: number; amount: number }

export interface WebhookResult {
  updates: StatusUpdate[];
  /** courier যা ফেরত চায় (যেমন Pathao: 202 ও একটা header) */
  status?: number;
  headers?: Record<string, string>;
  body?: any;
}

export interface AdapterContext {
  creds: Record<string, any>;
  options: Record<string, any>;
  /** আমাদের webhook-এর গোপন token (Pathao-র "webhook secret" হিসেবেও দেওয়া হয়) */
  webhookToken?: string | null;
  /** access token ইত্যাদি মনে রাখার জায়গা (memory-তে, account অনুযায়ী) */
  cache: Map<string, any>;
}

export interface CourierAdapter {
  key: string;
  /** কোন কোন ঘর লাগে: area picker দেখাতে UI এটা দেখে */
  /** required না হলে না বাছলেও চলে (courier ঠিকানা থেকে নিজে বোঝে) */
  areaLevels: { key: string; label: [string, string]; required: boolean; parent?: string }[];
  /** পাঠানোর পরে customer-এর জন্য tracking link */
  trackingUrl?(code: string, phone?: string | null): string;
  /** credential ঠিক আছে কি না: balance বা token দিয়ে যাচাই */
  test(ctx: AdapterContext): Promise<{ ok: true; balance?: number | null; info?: string | null }>;
  balance?(ctx: AdapterContext): Promise<number | null>;
  locations?(ctx: AdapterContext, level: string, parent?: Record<string, any>): Promise<Location[]>;
  create(ctx: AdapterContext, p: ParcelInput): Promise<ParcelCreated>;
  status(ctx: AdapterContext, ref: { consignmentId: string; trackingCode?: string | null; invoice?: string | null }): Promise<StatusUpdate>;
  /** webhook-এর body ও header থেকে update; গোপন key না মিললে throw */
  webhook?(ctx: AdapterContext, headers: Record<string, string | undefined>, body: any): WebhookResult;
  payments?(ctx: AdapterContext): Promise<CourierPaymentSummary[]>;
  paymentLines?(ctx: AdapterContext, id: string): Promise<CourierPaymentLine[]>;
}

export class CourierApiError extends Error {
  constructor(message: string, public status?: number, public body?: any) { super(message); }
}

/** সময়সীমাসহ JSON request; ভুল হলে courier-এর বার্তাসহ CourierApiError */
export async function http(url: string, init: { method?: string; headers?: Record<string, string>; body?: any; form?: Record<string, string>; timeoutMs?: number } = {}) {
  const headers: Record<string, string> = { Accept: 'application/json', ...(init.headers ?? {}) };
  let body: any;
  if (init.form) { body = new URLSearchParams(init.form).toString(); headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
  else if (init.body !== undefined) { body = JSON.stringify(init.body); headers['Content-Type'] = 'application/json'; }
  let res: Response;
  try {
    res = await fetch(url, { method: init.method ?? (body ? 'POST' : 'GET'), headers, body, signal: AbortSignal.timeout(init.timeoutMs ?? 25000) });
  } catch (e: any) {
    throw new CourierApiError(e?.name === 'TimeoutError' ? 'timeout' : `network: ${e?.cause?.code ?? e?.message ?? e}`);
  }
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!res.ok) throw new CourierApiError(pickMessage(json) ?? `HTTP ${res.status}${text && !json ? ': ' + text.slice(0, 200) : ''}`, res.status, json ?? text);
  return json ?? text;
}

/** courier-এর error body থেকে পড়ার মতো বার্তা */
export function pickMessage(j: any): string | null {
  if (!j || typeof j !== 'object') return null;
  const parts: string[] = [];
  if (typeof j.message === 'string') parts.push(j.message);
  else if (typeof j.error === 'string') parts.push(j.error);
  const errs = j.errors ?? j.validation_errors ?? (typeof j.message === 'object' ? j.message : null);
  if (errs && typeof errs === 'object') for (const [k, v] of Object.entries(errs)) parts.push(`${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`);
  return parts.length ? parts.join(' — ') : null;
}

export const num = (v: any): number | null => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v));
export const str = (v: any): string | null => (v === null || v === undefined || v === '' ? null : String(v));
