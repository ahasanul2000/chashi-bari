import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...v: ClassValue[]) => twMerge(clsx(v));

const n2 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const n3 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 });

/** ৳ 1,25,000.50 — লাখ-হাজার গোনার ধরনে */
export const money = (n: number | string | null | undefined) => (n == null || n === '' ? '—' : '৳ ' + n2.format(Number(n)));
export const qty = (n: number | string | null | undefined) => (n == null || n === '' ? '—' : n3.format(Number(n)));

/** আজকের তারিখ, ঢাকা সময়, YYYY-MM-DD */
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });

const dFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Dhaka' });
const dtFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Dhaka' });
/** "2026-12-09" বা ISO → 09 Dec 2026 */
export const date = (d: string | null | undefined) => {
  if (!d) return '—';
  const v = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T00:00:00+06:00') : new Date(d);
  return isNaN(+v) ? '—' : dFmt.format(v);
};
export const dateTime = (d: string | null | undefined) => (d ? dtFmt.format(new Date(d)) : '—');

/** বাংলা সংখ্যা → ইংরেজি (input-এ বাংলা কিবোর্ডে লিখলেও চলবে) */
export const enDigits = (s: string) => s.replace(/[০-৯]/g, (c) => String(c.charCodeAt(0) - 0x09e6));

export function downloadCsv(filename: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [header, ...rows].map((r) => r.map(esc).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
