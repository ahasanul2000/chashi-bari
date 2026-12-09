import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';

/**
 * দুই ভাষা: প্রতিটা লেখা [বাংলা, English] জোড়ায় থাকে — src/i18n/*.ts ফাইলে, এক জায়গায়।
 *   t(C.save)                → এখনকার ভাষার লেখা
 *   t(P.variantsCount(3))    → সংখ্যা/নাম বসানো লেখা (function entry)
 *   z.string().min(1, zm(X.nameRequired))  → zod-এর ভুলের বার্তা (validate করার সময় ভাষা বাছে)
 * ভাষা বদলালে পুরো app আবার render হয়, তাই module-level constant-এ t() ডাকবেন না — render-এর ভেতরে ডাকুন।
 */
export type Lang = 'bn' | 'en';
export type Msg = readonly [bn: string, en: string];
export type Dict = Record<string, Msg | ((...a: any[]) => Msg)>;

const KEY = 'cb.lang';
let current: Lang = localStorage.getItem(KEY) === 'en' ? 'en' : 'bn';
document.documentElement.lang = current;

export const getLang = () => current;
export const t = (m: Msg) => (current === 'bn' ? m[0] : m[1]);
/** zod-এর বার্তা: validate করার মুহূর্তে ভাষা অনুযায়ী */
export const zm = (m: Msg) => ({ error: () => t(m) });

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: current, setLang: () => {} });
export const useLang = () => useContext(Ctx);

export function LangProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [lang, set] = useState<Lang>(current);
  const setLang = useCallback((l: Lang) => {
    current = l;
    localStorage.setItem(KEY, l);
    document.documentElement.lang = l;
    set(l);
    // server থেকে আসা লেখা (অনুমতির নাম ইত্যাদি) নতুন ভাষায় আবার আনো
    qc.invalidateQueries();
  }, [qc]);
  // key বদলালে পুরো গাছ নতুন করে render হয় — সব t() নতুন ভাষা পায়
  return <Ctx.Provider value={{ lang, setLang }}><div key={lang} className="contents">{children}</div></Ctx.Provider>;
}
