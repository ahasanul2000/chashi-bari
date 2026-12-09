import { useEffect, useId, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Clock, Loader2, Phone, Send, XCircle } from 'lucide-react';
import { errMsg, post } from '@/lib/api';
import { useInvalidate } from '@/lib/queries';
import type { SmsLogRow, SmsPreview } from '@/lib/types';
import { cn, enDigits } from '@/lib/utils';
import { Badge, Button, Input, Textarea } from './ui/core';
import { Dialog } from './ui/overlay';
import { useDebounced } from './ui/combobox';
import { Field, applyServerError } from './form';
import { t, getLang, zm, type Msg } from '@/i18n';
import { C } from '@/i18n/common';
import { PLACEHOLDERS, QUICK_TEXTS, SM } from '@/i18n/sms';

/* ───────── অবস্থা ও ধরন ───────── */
const STATUS: Record<SmsLogRow['status'], { label: Msg; tone: 'green' | 'amber' | 'red' | 'blue'; icon: typeof Clock }> = {
  queued: { label: SM.stQueued, tone: 'amber', icon: Clock },
  sending: { label: SM.stSending, tone: 'blue', icon: Loader2 },
  sent: { label: SM.stSent, tone: 'green', icon: CheckCircle2 },
  failed: { label: SM.stFailed, tone: 'red', icon: XCircle },
};
export const SMS_STATUS_OPTIONS = (Object.keys(STATUS) as SmsLogRow['status'][]).map((k) => ({ value: k, label: t(STATUS[k].label) }));

/** "গেছে" — কিন্তু পরীক্ষা mode-এ পাঠানো হলে আলাদা করে বোঝানো */
export function SmsStatusBadge({ row }: { row: Pick<SmsLogRow, 'status' | 'provider'> }) {
  if (row.status === 'sent' && row.provider === 'log') return <Badge tone="violet" title={t(SM.testNotSentHint)}>{t(SM.testNotSent)}</Badge>;
  const s = STATUS[row.status];
  return <Badge tone={s.tone}><s.icon className={cn(row.status === 'sending' && 'animate-spin')} />{t(s.label)}</Badge>;
}
export function SmsStatusIcon({ row }: { row: Pick<SmsLogRow, 'status' | 'provider'> }) {
  const s = STATUS[row.status];
  const test = row.status === 'sent' && row.provider === 'log';
  return <s.icon aria-label={t(test ? SM.testNotSent : s.label)} className={cn('size-4 shrink-0', test ? 'text-violet-600 dark:text-violet-400' : { green: 'text-emerald-600 dark:text-emerald-400', amber: 'text-amber-600', red: 'text-destructive', blue: 'animate-spin text-sky-600' }[s.tone])} />;
}

const EVENT: Record<SmsLogRow['event'], Msg> = {
  order_confirmed: SM.evConfirmed, order_shipped: SM.evShipped, order_delivered: SM.evDelivered, order_returned: SM.evReturned, manual: SM.evManual, test: SM.evTest,
};
export const smsEventLabel = (e: string) => (EVENT[e as SmsLogRow['event']] ? t(EVENT[e as SmsLogRow['event']]) : e);
export const SMS_EVENT_OPTIONS = (Object.keys(EVENT) as SmsLogRow['event'][]).map((k) => ({ value: k, label: t(EVENT[k]) }));
export function SmsEventBadge({ event }: { event: string }) {
  const tone = event === 'manual' ? 'blue' : event === 'test' ? 'violet' : 'neutral';
  return <Badge tone={tone}>{smsEventLabel(event)}</Badge>;
}

/** queued/sending থাকলে কয়েক সেকেন্ড পরপর আবার আনা */
export const pendingRefetch = (rows: SmsLogRow[] | undefined) => (rows?.some((r) => r.status === 'queued' || r.status === 'sending') ? 4000 : false);

/** ব্যর্থ SMS আবার পাঠানো */
export function useRetrySms() {
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState<number | null>(null);
  const retry = async (id: number) => {
    setBusy(id);
    try {
      const r = await post<{ status: SmsLogRow['status']; error: string | null } | null>(`/sms/logs/${id}/retry`);
      if (r?.status === 'failed') toast.error(t(SM.retryFailed(r.error ?? '')));
      else if (r?.status === 'sent') toast.success(t(SM.retried));
      else toast.success(t(SM.retryQueued));
    } catch (e) { toast.error(errMsg(e)); }
    finally { await invalidate('/sms/logs'); setBusy(null); }
  };
  return { retry, busy };
}

/* ───────── নমুনা ───────── */
export function useSmsPreview(text: string, orderId?: number | null, enabled = true) {
  const dt = useDebounced(text, 400);
  const q = useQuery({
    queryKey: ['/sms/preview', dt, orderId ?? null],
    // orderId null = অর্ডার ছাড়া পাঠানো (নমুনা অর্ডার নয়, যা যাবে ঠিক তাই); undefined = settings-এর নমুনা
    queryFn: () => post<SmsPreview>('/sms/preview', { text: dt, orderId: orderId ?? undefined, sample: orderId === undefined }),
    enabled: enabled && !!dt.trim(), placeholderData: keepPreviousData, staleTime: 60_000, retry: false,
  });
  const empty = !text.trim();
  return { ...q, data: empty ? undefined : q.data, pending: !empty && (dt !== text || q.isFetching) };
}

export function SmsPreviewBox({ text, orderId, className }: { text: string; orderId?: number | null; className?: string }) {
  const { data, pending, error } = useSmsPreview(text, orderId);
  if (!text.trim()) return null;
  return (
    <div className={cn('rounded-lg border bg-muted/40 p-3', className)} aria-live="polite">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="font-medium">{t(SM.preview)}</span>
        {pending && <Loader2 className="size-3.5 animate-spin" />}
      </div>
      {error && !data ? <p className="text-sm text-destructive">{t(SM.previewError)}: {errMsg(error)}</p> : data ? (
        <>
          <p className={cn('whitespace-pre-wrap break-words text-sm leading-relaxed', pending && 'opacity-60')}>{data.message}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <Badge tone={data.parts > 2 ? 'red' : data.parts > 1 ? 'amber' : 'green'} className="num">{t(SM.partsX(data.parts))}</Badge>
            <span className="num">{t(SM.chars(data.length))}</span>
            <span>{t(data.unicode ? SM.unicode : SM.gsm)}</span>
            {orderId == null && <span className="basis-full">{data.sampleOrder ? t(SM.previewSample(data.sampleOrder)) : t(SM.previewNoOrder)}</span>}
          </div>
          {data.parts > 2 && (
            <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400"><AlertTriangle className="mt-px size-3.5 shrink-0" />{t(SM.manyParts(data.parts))}</p>
          )}
        </>
      ) : <div className="h-10 animate-pulse rounded bg-muted" />}
    </div>
  );
}

/* ───────── লেখার বাক্স: placeholder বসানো + নমুনা ───────── */
export function SmsTextarea({ value, onChange, id, invalid, rows = 3, placeholder, orderId, preview = true, chips = true, className, onBlur, maxLength = 1000 }: {
  value: string; onChange: (v: string) => void; id?: string; invalid?: boolean; rows?: number; placeholder?: string;
  orderId?: number | null; preview?: boolean; chips?: boolean; className?: string; onBlur?: () => void; maxLength?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = (key: string) => {
    const el = ref.current;
    const tok = `{${key}}`;
    const s = el?.selectionStart ?? value.length, e = el?.selectionEnd ?? value.length;
    // আগে-পরে ফাঁকা না থাকলে একটা ফাঁকা দিই, যাতে শব্দের সাথে লেগে না যায়
    const before = value.slice(0, s), after = value.slice(e);
    const pre = before && !/\s$/.test(before) ? ' ' : '';
    const next = before + pre + tok + after;
    onChange(next);
    const pos = (before + pre + tok).length;
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(pos, pos); });
  };
  return (
    <div className={cn('space-y-2', className)}>
      <Textarea ref={ref} id={id} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} maxLength={maxLength}
        aria-invalid={invalid || undefined} placeholder={placeholder} className="text-[15px]" />
      {chips && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">{t(SM.insert)}</span>
          {PLACEHOLDERS.map((p) => (
            <button key={p.key} type="button" onClick={() => insert(p.key)} title={`{${p.key}}`}
              className="rounded-full border bg-card px-2 py-0.5 text-xs text-foreground/80 transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary">
              {t(p.label)}
            </button>
          ))}
        </div>
      )}
      {preview && <SmsPreviewBox text={value} orderId={orderId} />}
    </div>
  );
}

/* ───────── SMS পাঠানোর dialog ───────── */
const sendSchema = z.object({
  phone: z.string().transform((v) => enDigits(v).replace(/[\s-]/g, '').replace(/^\+?88/, '')).pipe(z.string().regex(/^01[3-9]\d{8}$/, zm(SM.phoneInvalid))),
  message: z.string().refine((v) => v.trim().length > 0, zm(SM.messageRequired)),
});

export function SendSmsDialog({ open, onOpenChange, phone = '', orderId, customerName }: {
  open: boolean; onOpenChange: (o: boolean) => void; phone?: string | null; orderId?: number | null; customerName?: string | null;
}) {
  const invalidate = useInvalidate();
  const pid = useId(), mid = useId();
  const [lang, setLang] = useState<0 | 1>(0);
  const form = useForm({ resolver: zodResolver(sendSchema), defaultValues: { phone: phone ?? '', message: '' } });
  useEffect(() => { if (open) { form.reset({ phone: phone ?? '', message: '' }); setLang(getLang() === 'en' ? 1 : 0); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const errors = form.formState.errors;

  const submit = form.handleSubmit(async (v) => {
    try {
      const r = await post<{ parts: number }>('/sms/send', { phone: v.phone, message: v.message.trim(), orderId: orderId ?? undefined });
      await invalidate('/sms/logs');
      toast.success(t(SM.sentToast(r.parts)));
      onOpenChange(false);
    } catch (e) { applyServerError(form, e); }
  });

  const who = [customerName, phone].filter(Boolean).join(' · ');
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(SM.sendTitle)} description={orderId && who ? t(SM.sendTo(who)) : undefined}
      footer={<>
        <Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button>
        <Button onClick={submit} loading={form.formState.isSubmitting}><Send />{t(SM.send)}</Button>
      </>}>
      <form onSubmit={submit} className="space-y-4" noValidate autoComplete="off">
        <Field label={t(SM.phone)} required error={errors.phone?.message} htmlFor={pid}>
          <div className="relative">
            <Phone className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input id={pid} type="tel" inputMode="tel" placeholder="01XXXXXXXXX" className="num pl-9" aria-invalid={!!errors.phone || undefined}
              autoFocus={!phone} {...form.register('phone')} />
          </div>
        </Field>
        {orderId != null && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-medium">{t(SM.quickTexts)}</span>
              <div role="group" aria-label={t(SM.smsLang)} className="inline-flex h-7 items-center rounded-md border bg-card p-0.5 text-xs">
                {(['বাংলা', 'English'] as const).map((l, i) => (
                  <button key={l} type="button" aria-pressed={lang === i} onClick={() => setLang(i as 0 | 1)}
                    className={cn('h-full rounded px-2', lang === i ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}>{l}</button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TEXTS.map((q, i) => (
                <Button key={i} type="button" variant="outline" size="sm" className="h-7 rounded-full px-2.5 text-xs"
                  onClick={() => { form.setValue('message', q.text[lang], { shouldValidate: !!errors.message }); document.getElementById(mid)?.focus(); }}>
                  {t(q.label)}
                </Button>
              ))}
            </div>
          </div>
        )}
        <Field label={t(SM.message)} required error={errors.message?.message} htmlFor={mid}>
          <Controller control={form.control} name="message" render={({ field }) => (
            <SmsTextarea id={mid} value={field.value} onChange={field.onChange} onBlur={field.onBlur} invalid={!!errors.message} rows={4}
              placeholder={t(SM.messagePh)} orderId={orderId ?? null} chips={orderId != null} />
          )} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
