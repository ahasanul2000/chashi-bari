import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { AlertTriangle, FlaskConical, KeyRound, RefreshCw, RotateCcw, Save, Send, Wallet } from 'lucide-react';
import { errMsg, get, post, put } from '@/lib/api';
import { useInvalidate } from '@/lib/queries';
import type { SmsEvent, SmsSettings as Settings } from '@/lib/types';
import { cn, enDigits } from '@/lib/utils';
import { Badge, Button, Card, CardHeader, Input, Skeleton, Switch } from '@/components/ui/core';
import { Select } from '@/components/ui/overlay';
import { Field, SwitchField, applyServerError } from '@/components/form';
import { SmsTextarea } from '@/components/sms';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { SMS_EVENTS, SM } from '@/i18n/sms';

const ev = z.object({ on: z.boolean(), text: z.string().max(1000, zm(SM.textTooLong)) });
const schema = z.object({
  enabled: z.boolean(),
  provider: z.string().min(1),
  events: z.object({ order_confirmed: ev, order_shipped: ev, order_delivered: ev, order_returned: ev }),
  creds: z.record(z.string(), z.string()),
}).superRefine((v, ctx) => {
  for (const e of SMS_EVENTS) if (v.events[e.key].on && !v.events[e.key].text.trim()) ctx.addIssue({ code: 'custom', path: ['events', e.key, 'text'], message: t(SM.textRequired) });
});
type FormV = z.infer<typeof schema>;

/** একটা gateway-এর সংরক্ষিত তথ্য form-এ: গোপনগুলো খালি (placeholder-এ ••••), বাকিগুলো যেমন আছে */
function credsFor(s: Settings, provider: string) {
  const all = new Set(s.providers.flatMap((p) => p.fields.map((f) => f.key)));
  const p = s.providers.find((x) => x.key === provider);
  const saved = s.savedCreds?.[provider] ?? (provider === s.provider ? s.creds : {});
  return Object.fromEntries([...all].map((k) => {
    const f = p?.fields.find((x) => x.key === k);
    return [k, f && !f.secret ? saved[k] ?? '' : ''];
  }));
}
const toForm = (s: Settings): FormV => ({ enabled: s.enabled, provider: s.provider, events: structuredClone(s.events), creds: credsFor(s, s.provider) });

export default function SmsSettings() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['/sms/settings'], queryFn: () => get<Settings>('/sms/settings') });
  const form = useForm<FormV>({ resolver: zodResolver(schema), defaultValues: { enabled: false, provider: '', events: {} as FormV['events'], creds: {} } });
  useEffect(() => { if (data) form.reset(toForm(data)); }, [data, form]);
  const invalidate = useInvalidate();
  const dirty = form.formState.isDirty;

  const submit = form.handleSubmit(async (v) => {
    const p = data?.providers.find((x) => x.key === v.provider);
    const creds = Object.fromEntries((p?.fields ?? []).map((f) => [f.key, (v.creds[f.key] ?? '').trim()]));
    try {
      const r = await put<Settings>('/sms/settings', { enabled: v.enabled, provider: v.provider, events: v.events, creds });
      qc.setQueryData(['/sms/settings'], r);
      form.reset(toForm(r));
      await invalidate('/sms/balance');
      toast.success(t(SM.saved));
    } catch (e) { applyServerError(form, e); }
  });

  if (isLoading) return <div className="space-y-4"><Skeleton className="h-72" /><Skeleton className="h-96" /></div>;
  if (error || !data) return <Card className="p-8 text-center text-sm text-destructive">{errMsg(error)}</Card>;

  return (
    <form onSubmit={submit} noValidate autoComplete="off" className="space-y-4">
      <GatewayCard form={form} data={data} onSave={submit} />
      <EventsCard form={form} defaults={data?.defaults} />
      <TestCard dirty={dirty} testMode={data.provider === 'log'} />
      {dirty && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-card/95 px-4 py-3 shadow-lg backdrop-blur animate-in">
          <span className="text-sm font-medium">{t(SM.unsaved)}</span>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => form.reset(toForm(data))}>{t(SM.discard)}</Button>
            <Button type="submit" size="sm" loading={form.formState.isSubmitting}><Save />{t(C.save)}</Button>
          </div>
        </div>
      )}
      <button type="submit" hidden />
    </form>
  );
}

type F = ReturnType<typeof useForm<FormV>>;

function GatewayCard({ form, data, onSave }: { form: F; data: Settings; onSave: () => void }) {
  const pid = useId();
  const provider = form.watch('provider');
  const enabled = form.watch('enabled');
  const p = data.providers.find((x) => x.key === provider);
  const savedProvider = data.providers.find((x) => x.key === data.provider);
  const saved = data.savedCreds?.[provider] ?? (provider === data.provider ? data.creds : {});
  const balance = useQuery({ queryKey: ['/sms/balance'], queryFn: () => get<{ balance: number | null; error?: string }>('/sms/balance'), enabled: !!savedProvider?.hasBalance, staleTime: 60_000 });
  const errors = form.formState.errors;

  return (
    <Card>
      <CardHeader title={t(SM.gatewayTitle)} description={t(SM.gatewayDesc)}
        actions={<Button type="button" size="sm" onClick={onSave} loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}><Save />{t(C.save)}</Button>} />
      <div className="space-y-4 p-5">
        <SwitchField form={form} name="enabled" label={t(SM.enabled)} hint={t(SM.enabledHint)} />
        {!enabled && (
          <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />{t(SM.offBanner)}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t(SM.gateway)} required htmlFor={pid} error={errors.provider?.message}>
            <Controller control={form.control} name="provider" render={({ field }) => (
              <Select id={pid} value={field.value} options={data.providers.map((x) => ({ value: x.key, label: x.label }))}
                onChange={(v) => { field.onChange(v); form.setValue('creds', credsFor(data, v), { shouldDirty: true }); form.clearErrors('creds'); }} />
            )} />
          </Field>
          {p?.hasBalance && (
            <Field label={t(SM.balance)}>
              {provider !== data.provider ? <p className="flex h-9 items-center text-sm text-muted-foreground">{t(SM.balanceAfterSave)}</p> : (
                <div className="flex h-9 items-center gap-2">
                  <Wallet className="size-4 text-muted-foreground" />
                  {balance.isLoading ? <Skeleton className="h-5 w-20" />
                    : balance.data?.balance != null ? <span className="num text-base font-semibold">৳ {balance.data.balance.toLocaleString('en-IN')}</span>
                      : <span className="min-w-0 truncate text-sm text-destructive" title={balance.data?.error ?? errMsg(balance.error)}>{t(SM.balanceError)}{balance.data?.error ? `: ${balance.data.error}` : ''}</span>}
                  <Button type="button" variant="ghost" size="icon-sm" onClick={() => balance.refetch()} aria-label={t(SM.refresh)} title={t(SM.refresh)}>
                    <RefreshCw className={cn(balance.isFetching && 'animate-spin')} />
                  </Button>
                </div>
              )}
            </Field>
          )}
        </div>

        {provider === 'log' && (
          <div className="flex items-start gap-2.5 rounded-lg border border-violet-300 bg-violet-50 px-3 py-2.5 text-sm text-violet-900 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200">
            <FlaskConical className="mt-0.5 size-4 shrink-0" />
            <div><Badge tone="violet" className="mb-1">{t(SM.testMode)}</Badge><p>{t(SM.testModeBanner)}</p></div>
          </div>
        )}

        {p && p.fields.length > 0 && (
          <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
            <div className="flex items-center gap-2 text-sm font-medium"><KeyRound className="size-4 text-muted-foreground" />{t(SM.credsTitle)}</div>
            {p.key === 'custom' && <p className="text-xs text-muted-foreground">{t(SM.customHelp)}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {p.fields.map((f) => {
                const err = (errors.creds as Record<string, { message?: string }> | undefined)?.[f.key]?.message;
                const has = saved?.[f.key];
                return (
                  <Field key={f.key} label={f.label} required={f.required && !(f.secret && has)} error={err} className={cn(f.key === 'url' && 'sm:col-span-2')}
                    hint={f.secret ? (has ? t(SM.savedKeep(has)) : t(SM.notSaved)) : undefined}>
                    <Controller control={form.control} name={`creds.${f.key}`} render={({ field }) => (
                      <Input type={f.secret ? 'password' : 'text'} autoComplete={f.secret ? 'new-password' : 'off'} className="num" value={field.value ?? ''}
                        onChange={field.onChange} onBlur={field.onBlur} aria-invalid={!!err || undefined}
                        placeholder={f.secret && has ? has : f.placeholder ?? ''} />
                    )} />
                  </Field>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

function EventsCard({ form, defaults }: { form: F; defaults?: Record<SmsEvent, string> }) {
  return (
    <Card>
      <CardHeader title={t(SM.eventsTitle)} description={t(SM.eventsDesc)} />
      <div className="divide-y">
        {SMS_EVENTS.map((e) => <EventRow key={e.key} form={form} e={e} def={defaults?.[e.key as SmsEvent] ?? ''} />)}
      </div>
    </Card>
  );
}

function EventRow({ form, e, def }: { form: F; e: (typeof SMS_EVENTS)[number]; def: string }) {
  const id = useId();
  const key = e.key as SmsEvent;
  const on = form.watch(`events.${key}.on`);
  const text = form.watch(`events.${key}.text`) ?? '';
  const err = form.formState.errors.events?.[key]?.text?.message;
  const isDefault = !def || text === def;
  return (
    <div className="space-y-3 p-5">
      <div className="flex items-start justify-between gap-4">
        <label htmlFor={`${id}-on`} className="min-w-0 cursor-pointer">
          <span className="block font-medium">{t(e.when)}</span>
          <span className="mt-0.5 block text-[13px] text-muted-foreground">{t(e.hint)}</span>
        </label>
        <Controller control={form.control} name={`events.${key}.on`} render={({ field }) => (
          <Switch id={`${id}-on`} checked={!!field.value} onCheckedChange={field.onChange} className="mt-0.5" />
        )} />
      </div>
      <div className={cn('transition-opacity', !on && 'opacity-60')}>
        <Field error={err} htmlFor={id}
          action={!isDefault ? (
            <Button type="button" variant="link" size="sm" className="ml-auto h-auto text-xs" onClick={() => form.setValue(`events.${key}.text`, def, { shouldDirty: true, shouldValidate: !!err })}>
              <RotateCcw className="size-3.5" />{t(SM.resetDefault)}
            </Button>
          ) : undefined}>
          <Controller control={form.control} name={`events.${key}.text`} render={({ field }) => (
            <SmsTextarea id={id} value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} invalid={!!err} rows={3} preview={on} />
          )} />
        </Field>
      </div>
    </div>
  );
}

function TestCard({ dirty, testMode }: { dirty: boolean; testMode: boolean }) {
  const pid = useId(), mid = useId();
  const invalidate = useInvalidate();
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const send = async () => {
    const ph = enDigits(phone).replace(/[\s-]/g, '').replace(/^\+?88/, '');
    if (!/^01[3-9]\d{8}$/.test(ph)) return setErr(t(SM.phoneInvalid));
    setErr(undefined); setBusy(true);
    try {
      await post('/sms/test', { phone: ph, message: message.trim() || undefined });
      toast.success(t(testMode ? SM.testLogged : SM.testSent));
    } catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(false); await invalidate('/sms/logs'); }
  };
  return (
    <Card>
      <CardHeader title={t(SM.testTitle)} description={t(SM.testDesc)}
        actions={<Button type="button" variant="ghost" size="sm" asChild><Link to="/sms?event=test">{t(SM.viewLog)} →</Link></Button>} />
      <div className="space-y-3 p-5">
        {dirty && <p className="flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-400"><AlertTriangle className="size-3.5" />{t(SM.testSaveFirst)}</p>}
        <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
          <Field label={t(SM.phone)} required htmlFor={pid} error={err}>
            <Input id={pid} type="tel" inputMode="tel" placeholder="01XXXXXXXXX" className="num" value={phone} aria-invalid={!!err || undefined}
              onChange={(e) => setPhone(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } }} />
          </Field>
          <Field label={<>{t(SM.message)} <span className="font-normal text-muted-foreground">({t(C.optional)})</span></>} htmlFor={mid}>
            <Input id={mid} value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} placeholder={t(SM.testMessagePh)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } }} />
          </Field>
        </div>
        <div className="flex justify-end">
          <Button type="button" variant="outline" onClick={send} loading={busy}><Send />{t(SM.sendTest)}</Button>
        </div>
      </div>
    </Card>
  );
}
