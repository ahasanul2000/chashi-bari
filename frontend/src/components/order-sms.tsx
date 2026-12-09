import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MessageSquareText, RotateCcw, Send } from 'lucide-react';
import { get, errMsg, type Page } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { SmsLogRow } from '@/lib/types';
import { cn, dateTime } from '@/lib/utils';
import { Button, Skeleton } from './ui/core';
import { Muted } from './common';
import { SendSmsDialog, SmsStatusIcon, pendingRefetch, smsEventLabel, useRetrySms } from './sms';
import { t } from '@/i18n';
import { SM } from '@/i18n/sms';

/**
 * অর্ডারের বিস্তারিত (OrderSheet)-এর ভেতরে: এই অর্ডারের SMS আর "SMS পাঠান"।
 * দেখতে orders.view বা sms.view লাগে; পাঠাতে sms.send।
 */
export function OrderSmsPanel({ orderId, phone, customerName }: { orderId: number; phone?: string | null; customerName?: string | null }) {
  const { can, canAny } = useAuth();
  const visible = canAny('orders.view', 'sms.view');
  const canSend = can('sms.send');
  const [sending, setSending] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ['/sms/logs', { orderId, pageSize: 50 }],
    queryFn: () => get<Page<SmsLogRow>>('/sms/logs', { orderId, pageSize: 50 }),
    enabled: visible,
    refetchInterval: (q) => pendingRefetch(q.state.data?.rows),
  });
  const { retry, busy } = useRetrySms();
  if (!visible) return null;
  const rows = data?.rows ?? [];

  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">{t(SM.orderSms)}{rows.length > 0 && <span className="num ml-1.5 font-normal text-muted-foreground">({rows.length})</span>}</h4>
        {canSend && (phone
          ? <Button variant="outline" size="sm" onClick={() => setSending(true)}><Send />{t(SM.sendSms)}</Button>
          : <Muted>{t(SM.noPhone)}</Muted>)}
      </div>
      {isLoading ? <Skeleton className="h-16" />
        : error ? <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{t(SM.orderSmsError)}: {errMsg(error)}</p>
          : !rows.length ? (
            <p className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2.5 text-sm text-muted-foreground"><MessageSquareText className="size-4 shrink-0" />{t(SM.orderNoSms)}</p>
          ) : (
            <div className="divide-y rounded-lg border">
              {rows.map((r) => <SmsRow key={r.id} r={r} canRetry={canSend} retrying={busy === r.id} onRetry={() => retry(r.id)} />)}
            </div>
          )}
      {canSend && phone && <SendSmsDialog open={sending} onOpenChange={setSending} phone={phone} orderId={orderId} customerName={customerName} />}
    </section>
  );
}

function SmsRow({ r, canRetry, retrying, onRetry }: { r: SmsLogRow; canRetry: boolean; retrying: boolean; onRetry: () => void }) {
  const [open, setOpen] = useState(false);
  const long = r.message.length > 90;
  return (
    <div className="flex gap-2.5 px-3 py-2 text-sm">
      <span className="pt-0.5"><SmsStatusIcon row={r} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-medium">{smsEventLabel(r.event)}</span>
          <Muted className="num">{dateTime(r.createdAt)}{r.createdBy ? ` · ${r.createdBy}` : ''}</Muted>
          {r.parts > 1 && <Muted className="num">· {t(SM.partsX(r.parts))}</Muted>}
          {r.status === 'sent' && r.provider === 'log' && <Muted className="text-violet-700 dark:text-violet-400">· {t(SM.testNotSent)}</Muted>}
        </div>
        <button type="button" onClick={() => long && setOpen((o) => !o)} aria-expanded={long ? open : undefined}
          className={cn('mt-0.5 block w-full text-left text-[13px] leading-relaxed text-muted-foreground', long && 'cursor-pointer hover:text-foreground', !open && 'line-clamp-2')}>
          {r.message}
        </button>
        {r.status === 'failed' && r.error && <p className="mt-0.5 break-words text-xs text-destructive">{r.error}</p>}
      </div>
      {r.status === 'failed' && canRetry && (
        <Button variant="ghost" size="sm" className="h-7 shrink-0 px-2" onClick={onRetry} loading={retrying}>{!retrying && <RotateCcw />}{t(SM.retry)}</Button>
      )}
    </div>
  );
}
