import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { cn, money, qty } from '@/lib/utils';
import { Badge, Card, Skeleton } from './ui/core';
import { t, type Msg } from '@/i18n';
import { C } from '@/i18n/common';

export function StatCard({ label, value, icon: Icon, hint, tone = 'default', loading, to }: {
  label: ReactNode; value: ReactNode; icon?: LucideIcon; hint?: ReactNode; tone?: 'default' | 'warn' | 'danger' | 'info'; loading?: boolean; to?: string;
}) {
  const iconTone = { default: 'bg-secondary text-primary', warn: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300', danger: 'bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300', info: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300' }[tone];
  const body = (
    <Card className={cn('p-5 transition-shadow', to && 'hover:shadow-md hover:border-primary/30')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-muted-foreground">{label}</p>
          {loading ? <Skeleton className="mt-2 h-7 w-24" /> : <p className="num mt-1.5 truncate text-2xl font-semibold tracking-tight">{value}</p>}
          {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
        </div>
        {Icon && <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg', iconTone)}><Icon className="size-5" /></span>}
      </div>
    </Card>
  );
  return to ? <Link to={to} className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40">{body}</Link> : body;
}

const DOC_STATUS: Record<string, { label: Msg; tone: 'green' | 'amber' | 'red' | 'blue' | 'neutral' }> = {
  received: { label: C.received, tone: 'green' },
  in_transit: { label: C.inTransit, tone: 'amber' },
  cancelled: { label: C.cancelled, tone: 'red' },
};
export function DocStatus({ status }: { status: string }) {
  const s = DOC_STATUS[status];
  return <Badge tone={s?.tone ?? 'neutral'}>{s ? t(s.label) : status}</Badge>;
}

export function StockBadge({ status, onHand, unit }: { status: 'ok' | 'low' | 'out'; onHand: number; unit?: string | null }) {
  const tone = status === 'out' ? 'red' : status === 'low' ? 'amber' : 'green';
  return <Badge tone={tone} className="num">{qty(onHand)}{unit ? ` ${unit}` : ''}</Badge>;
}

export function stockStatus(onHand: number, minStock: number): 'ok' | 'low' | 'out' {
  return onHand <= 0 ? 'out' : onHand <= minStock ? 'low' : 'ok';
}

export const MOVEMENT_LABEL: Record<string, { label: Msg; tone: 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'neutral' }> = {
  opening: { label: C.mvOpening, tone: 'blue' },
  purchase: { label: C.mvPurchase, tone: 'green' },
  purchase_cancel: { label: C.mvPurchaseCancel, tone: 'red' },
  wastage: { label: C.mvWastage, tone: 'red' },
  adjust: { label: C.mvAdjust, tone: 'violet' },
  transfer_out: { label: C.mvTransferOut, tone: 'amber' },
  transfer_in: { label: C.mvTransferIn, tone: 'blue' },
};

/** বিস্তারিত দেখার জন্য label–value তালিকা */
export function InfoList({ items, cols = 2 }: { items: { label: ReactNode; value: ReactNode; full?: boolean }[]; cols?: 1 | 2 | 3 }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-3 text-sm', cols === 2 && 'sm:grid-cols-2', cols === 3 && 'sm:grid-cols-3')}>
      {items.map((i, k) => (
        <div key={k} className={cn('min-w-0', i.full && 'sm:col-span-full')}>
          <dt className="text-xs text-muted-foreground">{i.label}</dt>
          <dd className="mt-0.5 break-words font-medium">{i.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** টাকার সারাংশ (subtotal, discount, total…) */
export function Totals({ rows }: { rows: { label: ReactNode; value: number | null | undefined; strong?: boolean; negative?: boolean; tone?: 'red' | 'green' }[] }) {
  return (
    <dl className="space-y-1.5 text-sm">
      {rows.map((r, i) => (
        <div key={i} className={cn('flex items-center justify-between gap-6', r.strong && 'border-t pt-2 text-base font-semibold')}>
          <dt className={cn(!r.strong && 'text-muted-foreground')}>{r.label}</dt>
          <dd className={cn('num', r.tone === 'red' && 'text-destructive', r.tone === 'green' && 'text-emerald-600 dark:text-emerald-400')}>{r.negative && r.value ? '− ' : ''}{money(r.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Muted({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('text-xs text-muted-foreground', className)}>{children}</span>;
}

/** কোড — monospace ধরনের ছোট লেখা */
export function Code({ children }: { children: ReactNode }) {
  return <span className="num whitespace-nowrap rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">{children}</span>;
}
