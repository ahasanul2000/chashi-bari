import { AsyncLocalStorage } from 'node:async_hooks';

/** প্রতিটা request-এর ভাষা (X-Lang header: bn | en)। ডিফল্ট বাংলা। */
export type Lang = 'bn' | 'en';
export type Msg = readonly [bn: string, en: string];

const store = new AsyncLocalStorage<Lang>();

/** Express middleware: header থেকে ভাষা নিয়ে বাকি request সেই ভাষায় চলে */
export function langMiddleware(req: { headers: Record<string, unknown> }, _res: unknown, next: () => void) {
  const h = String(req.headers['x-lang'] ?? '').toLowerCase();
  store.run(h === 'en' ? 'en' : 'bn', next);
}

export const currentLang = (): Lang => store.getStore() ?? 'bn';
/** এখনকার request-এর ভাষায় লেখা */
export const tr = (bn: string, en: string) => (currentLang() === 'en' ? en : bn);
export const trm = (m: Msg) => tr(m[0], m[1]);
/** zod-এর বার্তা: validate করার মুহূর্তে ভাষা বাছে */
export const ze = (bn: string, en: string) => ({ error: () => tr(bn, en) });
