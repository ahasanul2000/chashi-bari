import { CourierApiError, http } from '../courier/adapters/types';

/**
 * SMS gateway। নতুন gateway যোগ করতে এখানে একটা adapter লিখুন।
 * "custom" দিয়ে যেকোনো HTTP gateway চালানো যায় (URL-এ {phone}, {message}, {apiKey}, {senderId} বসিয়ে)।
 */
export interface SmsCreds { apiKey?: string; senderId?: string; url?: string; method?: 'GET' | 'POST'; successText?: string }
export interface SmsSendResult { ok: boolean; response: string; error?: string | null }

export interface SmsProvider {
  key: string;
  label: [string, string];
  fields: { key: keyof SmsCreds; label: [string, string]; secret?: boolean; required?: boolean; placeholder?: string }[];
  send(c: SmsCreds, phone880: string, message: string): Promise<SmsSendResult>;
  balance?(c: SmsCreds): Promise<number | null>;
}

const short = (x: any) => (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 500);
const fail = (e: any): SmsSendResult => ({ ok: false, response: short(e instanceof CourierApiError ? e.body ?? e.message : e?.message ?? e), error: e?.message ?? String(e) });

const bulkBase = () => (process.env.BULKSMSBD_BASE_URL || 'https://bulksmsbd.net/api').replace(/\/$/, '');
const netBase = () => (process.env.SMSNETBD_BASE_URL || 'https://api.sms.net.bd').replace(/\/$/, '');
const BULK_ERR: Record<number, string> = {
  1001: 'Invalid number', 1002: 'Sender ID ভুল বা বন্ধ (sender id not correct/disabled)', 1003: 'Required field missing', 1005: 'Internal error',
  1006: 'Balance validity not available', 1007: 'Balance শেষ (insufficient balance)', 1011: 'User ID not found', 1012: 'Masking SMS must be in Bangla',
  1018: 'Account disabled', 1031: 'Account not verified', 1032: 'IP whitelist-এ নেই (IP not whitelisted)',
};
const NET_ERR: Record<number, string> = {
  405: 'Authorization required (API key)', 410: 'Account expired', 413: 'Invalid sender ID', 414: 'Empty message', 415: 'Message too long',
  416: 'No valid number', 417: 'Balance শেষ (insufficient balance)', 420: 'Content blocked',
};

/** bulksmsbd.net — response_code 202 মানে পাঠানো হয়েছে */
const bulksmsbd: SmsProvider = {
  key: 'bulksmsbd', label: ['BulkSMSBD', 'BulkSMSBD'],
  fields: [
    { key: 'apiKey', label: ['API Key', 'API Key'], secret: true, required: true },
    { key: 'senderId', label: ['Sender ID', 'Sender ID'], required: true, placeholder: '8809617…' },
  ],
  async send(c, phone, message) {
    try {
      // বাংলা থাকলে type=unicode, না হলে ভাঙা অক্ষর যায়
      const type = smsParts(message).unicode ? 'unicode' : 'text';
      const r = await http(`${bulkBase()}/smsapi`, { method: 'POST', form: { api_key: c.apiKey ?? '', type, number: phone, senderid: c.senderId ?? '', message } });
      const code = Number(r?.response_code ?? r);
      return code === 202 ? { ok: true, response: short(r) } : { ok: false, response: short(r), error: BULK_ERR[code] ?? (r?.error_message || r?.success_message || `code ${code}`) };
    } catch (e) { return fail(e); }
  },
  async balance(c) {
    const r = await http(`${bulkBase()}/getBalanceApi?api_key=${encodeURIComponent(c.apiKey ?? '')}`);
    // পুরনো version শুধু সংখ্যা ফেরত দেয়
    if (typeof r === 'number' || (typeof r === 'string' && !isNaN(Number(r)))) return Number(r);
    if (r?.balance === undefined) throw new Error(BULK_ERR[Number(r?.response_code)] ?? r?.error_message ?? short(r));
    return Number(r.balance);
  },
};

/** sms.net.bd (Alpha Net) — error 0 মানে পাঠানো হয়েছে */
const smsnetbd: SmsProvider = {
  key: 'smsnetbd', label: ['sms.net.bd (Alpha)', 'sms.net.bd (Alpha)'],
  fields: [
    { key: 'apiKey', label: ['API Key', 'API Key'], secret: true, required: true },
    { key: 'senderId', label: ['Sender ID (ঐচ্ছিক)', 'Sender ID (optional)'] },
  ],
  async send(c, phone, message) {
    try {
      const form: Record<string, string> = { api_key: c.apiKey ?? '', msg: message, to: phone };
      if (c.senderId) form.sender_id = c.senderId;
      const r = await http(`${netBase()}/sendsms`, { method: 'POST', form });
      return Number(r?.error) === 0 ? { ok: true, response: short(r) } : { ok: false, response: short(r), error: NET_ERR[Number(r?.error)] ?? (r?.msg || `error ${r?.error}`) };
    } catch (e) { return fail(e); }
  },
  async balance(c) {
    const r = await http(`${netBase()}/user/balance/?api_key=${encodeURIComponent(c.apiKey ?? '')}`);
    if (Number(r?.error) !== 0) throw new Error(r?.msg || short(r));
    return Number(r?.data?.balance ?? 0);
  },
};

/** যেকোনো gateway: URL-এ {phone} {message} {apiKey} {senderId} */
const custom: SmsProvider = {
  key: 'custom', label: ['অন্য gateway (URL দিয়ে)', 'Other gateway (by URL)'],
  fields: [
    { key: 'url', label: ['URL', 'URL'], required: true, placeholder: 'https://…/send?key={apiKey}&to={phone}&text={message}' },
    { key: 'method', label: ['Method (GET/POST)', 'Method (GET/POST)'] },
    { key: 'apiKey', label: ['API Key', 'API Key'], secret: true },
    { key: 'senderId', label: ['Sender ID', 'Sender ID'] },
    { key: 'successText', label: ['সফল হলে উত্তরে থাকে', 'Success response contains'], placeholder: 'success' },
  ],
  async send(c, phone, message) {
    const fill = (s: string) => s.replace(/\{(phone|message|apiKey|senderId)\}/g, (_, k) => encodeURIComponent(k === 'phone' ? phone : k === 'message' ? message : (c as any)[k] ?? ''));
    try {
      const [base, query] = fill(c.url ?? '').split('?');
      const post = String(c.method ?? 'GET').trim().toUpperCase() === 'POST';
      const r = post
        ? await http(base, { method: 'POST', form: Object.fromEntries(new URLSearchParams(query ?? '')) })
        : await http(fill(c.url ?? ''));
      const text = short(r);
      if (c.successText && !text.toLowerCase().includes(c.successText.toLowerCase())) return { ok: false, response: text, error: text };
      return { ok: true, response: text };
    } catch (e) { return fail(e); }
  },
};

/** পরীক্ষার জন্য: আসলে পাঠায় না, শুধু log-এ লেখে */
const logOnly: SmsProvider = {
  key: 'log', label: ['পরীক্ষা (পাঠাবে না, শুধু log)', 'Test mode (log only, nothing sent)'], fields: [],
  async send() { return { ok: true, response: 'test mode — not sent' }; },
};

export const SMS_PROVIDERS: SmsProvider[] = [bulksmsbd, smsnetbd, custom, logOnly];
export const smsProvider = (key: string) => SMS_PROVIDERS.find((p) => p.key === key);

/** GSM-7 অক্ষর হলে ১৬০/১৫৩, বাংলা (unicode) হলে ৭০/৬৭ অক্ষরে এক SMS */
const GSM = /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]*$/;
export function smsParts(text: string) {
  const unicode = !GSM.test(text);
  const ext = unicode ? 0 : (text.match(/[\^{}\\[~\]|€]/g) ?? []).length;
  const len = unicode ? [...text].length : text.length + ext;
  const [one, multi] = unicode ? [70, 67] : [160, 153];
  return { unicode, length: len, parts: len === 0 ? 0 : len <= one ? 1 : Math.ceil(len / multi) };
}
