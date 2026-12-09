import { Plus, Trash2 } from 'lucide-react';
import { t, type Msg } from '@/i18n';
import { SA } from '@/i18n/sales';
import { useAccounts } from '@/lib/queries';
import type { OrderChannel, OrderStatus } from '@/lib/types';
import { cn, money } from '@/lib/utils';
import { NumberInput } from './form';
import { Badge, Button } from './ui/core';
import { Select } from './ui/overlay';

export const ORDER_STATUS: Record<OrderStatus, { label: Msg; tone: 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'neutral' }> = {
  pending: { label: SA.stPending, tone: 'neutral' },
  confirmed: { label: SA.stConfirmed, tone: 'blue' },
  packed: { label: SA.stPacked, tone: 'violet' },
  shipped: { label: SA.stShipped, tone: 'amber' },
  delivered: { label: SA.stDelivered, tone: 'green' },
  partial: { label: SA.stPartial, tone: 'green' },
  returned: { label: SA.stReturned, tone: 'red' },
  cancelled: { label: SA.stCancelled, tone: 'red' },
  completed: { label: SA.stCompleted, tone: 'green' },
};
export const ONLINE_FLOW: OrderStatus[] = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'partial', 'returned', 'cancelled'];

export function OrderStatusBadge({ status }: { status: OrderStatus | string }) {
  const s = ORDER_STATUS[status as OrderStatus];
  return <Badge tone={s?.tone ?? 'neutral'}>{s ? t(s.label) : status}</Badge>;
}

export const CHANNEL: Record<OrderChannel, Msg> = { online: SA.chOnline, pos: SA.chPos, wholesale: SA.chWholesale };
export function ChannelBadge({ channel }: { channel: OrderChannel }) {
  return <Badge tone={channel === 'online' ? 'blue' : channel === 'pos' ? 'violet' : 'amber'}>{t(CHANNEL[channel])}</Badge>;
}

/** একাধিক ভাবে টাকা নেওয়া (cash + bKash)। value-তে amount string, যাতে input খালি রাখা যায় */
export interface PayLine { accountId: string; amount: string }
export function PaymentsEditor({ value, onChange, max, className, disabled }: {
  value: PayLine[]; onChange: (v: PayLine[]) => void; max?: number; className?: string; disabled?: boolean;
}) {
  const acc = useAccounts();
  const set = (i: number, p: Partial<PayLine>) => onChange(value.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const used = value.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  return (
    <div className={cn('space-y-2', className)}>
      {value.map((p, i) => (
        <div key={i} className="flex items-center gap-2">
          <Select value={p.accountId} onChange={(v) => set(i, { accountId: v })} options={acc.options} className="w-36 shrink-0" disabled={disabled} />
          <NumberInput value={p.amount} onChange={(v) => set(i, { amount: v })} prefix="৳" className="flex-1" disabled={disabled} placeholder="0" />
          {value.length > 1 && (
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => onChange(value.filter((_, k) => k !== i))} aria-label={t(SA.removePayment)} disabled={disabled}><Trash2 /></Button>
          )}
        </div>
      ))}
      {value.length < 4 && (
        <Button type="button" variant="link" size="sm" className="h-auto" disabled={disabled}
          onClick={() => onChange([...value, { accountId: acc.list.find((a) => !value.some((v) => v.accountId === String(a.id)))?.id.toString() ?? acc.defaultId, amount: max != null ? String(Math.max(max - used, 0) || '') : '' }])}>
          <Plus />{t(SA.addPayment)}
        </Button>
      )}
    </div>
  );
}
export const payLinesToApi = (v: PayLine[]) => v.filter((p) => p.accountId && Number(p.amount) > 0).map((p) => ({ accountId: Number(p.accountId), amount: Number(p.amount) }));
export const payTotal = (v: PayLine[]) => Math.round(v.reduce((s, p) => s + (Number(p.amount) || 0), 0) * 100) / 100;

/** টাকা দেখানো, মাইনাস লাল */
export const Signed = ({ v, className }: { v: number; className?: string }) => <span className={cn('num', v < 0 && 'text-destructive', className)}>{money(v)}</span>;
