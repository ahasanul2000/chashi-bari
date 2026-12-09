import { useSearchParams } from 'react-router-dom';
import { Banknote, Landmark, Smartphone, Wallet, type LucideIcon } from 'lucide-react';
import { t, type Msg } from '@/i18n';
import { F } from '@/i18n/finance';
import type { Account } from '@/lib/types';
import { today } from '@/lib/utils';
import { cn } from '@/lib/utils';

export const ACCOUNT_TYPE: Record<Account['type'], { label: Msg; icon: LucideIcon; tone: string }> = {
  cash: { label: F.typeCash, icon: Banknote, tone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  mobile: { label: F.typeMobile, icon: Smartphone, tone: 'bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300' },
  bank: { label: F.typeBank, icon: Landmark, tone: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300' },
  other: { label: F.typeOther, icon: Wallet, tone: 'bg-muted text-muted-foreground' },
};

export function AccountIcon({ type, className }: { type: string; className?: string }) {
  const a = ACCOUNT_TYPE[type as Account['type']] ?? ACCOUNT_TYPE.other;
  return <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg', a.tone, className)}><a.icon className="size-5" /></span>;
}

export const ENTRY_KIND: Record<string, { label: Msg; tone: 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'neutral' }> = {
  opening: { label: F.kOpening, tone: 'neutral' },
  supplier_payment: { label: F.kSupplierPayment, tone: 'amber' },
  expense: { label: F.kExpense, tone: 'red' },
  customer_payment: { label: F.kCustomerPayment, tone: 'green' },
  customer_refund: { label: F.kCustomerRefund, tone: 'amber' },
  courier_payout: { label: F.kCourierPayout, tone: 'blue' },
  transfer: { label: F.kTransfer, tone: 'violet' },
  adjust: { label: F.kAdjust, tone: 'neutral' },
};

/** এই মাসের ১ তারিখ */
export const monthStart = () => today().slice(0, 8) + '01';

/** Report-এর তারিখ URL-এ (?from&to); না থাকলে এই মাস */
export function useUrlRange() {
  const [sp, setSp] = useSearchParams();
  const from = sp.get('from') ?? monthStart();
  const to = sp.get('to') ?? today();
  const set = (f: string, tt: string) => setSp((p) => {
    const n = new URLSearchParams(p);
    // খালি করলে "সব সময়" নয়, আবার এই মাস
    if (f) n.set('from', f); else n.delete('from');
    if (tt) n.set('to', tt); else n.delete('to');
    return n;
  }, { replace: true });
  return { from, to, set };
}

/** টাকা — + হলে সবুজ, − হলে লাল */
export const toneOf = (v: number) => (v > 0 ? 'text-emerald-600 dark:text-emerald-400' : v < 0 ? 'text-destructive' : 'text-muted-foreground');

export const pct = (n: number | null | undefined) => (n == null || !isFinite(n) ? '—' : `${Math.round(n * 10) / 10}%`);

export const kindLabel = (k: string) => (ENTRY_KIND[k] ? t(ENTRY_KIND[k].label) : k);
