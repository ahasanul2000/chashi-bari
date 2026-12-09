import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

// Courier API key-এর মতো গোপন তথ্য database-এ AES-256-GCM দিয়ে রাখা হয়।
// Key: .env-এ CREDENTIALS_KEY (32 byte, base64)। এটা হারালে পুরনো key আর পড়া যাবে না।
function key() {
  const k = Buffer.from(process.env.CREDENTIALS_KEY || '', 'base64');
  if (k.length !== 32) throw new Error('CREDENTIALS_KEY .env-এ নেই বা 32 byte নয় (base64)');
  return k;
}

export function encryptJson(obj: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

export function decryptJson<T = any>(s: string | null): T | null {
  if (!s) return null;
  const [v, iv, tag, data] = s.split(':');
  if (v !== 'v1') throw new Error('অজানা encryption format');
  const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8'));
}

/** UI-তে দেখানোর জন্য: শেষ ৪ অক্ষর ছাড়া লুকানো */
export const mask = (s: string) => (s.length <= 4 ? '••••' : '••••' + s.slice(-4));
