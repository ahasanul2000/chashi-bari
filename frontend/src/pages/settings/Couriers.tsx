import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import { toast } from 'sonner';
import { CheckCircle2, Copy, KeyRound, Pencil, Plug, Plus, RefreshCw, Settings2, Star, Trash2, Truck, Webhook, XCircle } from 'lucide-react';
import { del, errMsg, get, post, put } from '@/lib/api';
import { useInvalidate } from '@/lib/queries';
import type { CourierAccount, CourierProvider } from '@/lib/types';
import { Badge, Button, Card, CardHeader, Input, Label, Skeleton } from '@/components/ui/core';
import { Dialog, useConfirm } from '@/components/ui/overlay';
import { Field, SelectField, SwitchField, TextField, TextareaField, applyServerError } from '@/components/form';
import { EmptyState } from '@/components/data-table';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { ST } from '@/i18n/admin';
import { CR } from '@/i18n/courier';
import { dateTime, money } from '@/lib/utils';

export default function CouriersSettings() {
  const providers = useQuery({ queryKey: ['/couriers/providers'], queryFn: () => get<CourierProvider[]>('/couriers/providers'), staleTime: Infinity });
  const accounts = useQuery({ queryKey: ['/couriers'], queryFn: () => get<CourierAccount[]>('/couriers') });
  const [editing, setEditing] = useState<CourierAccount | 'new' | null>(null);
  const [hookId, setHookId] = useState<number | null>(null);
  const confirm = useConfirm();
  const invalidate = useInvalidate();

  const remove = async (a: CourierAccount) => {
    if (!(await confirm({ title: t(ST.deleteAccountX(a.name)), description: t(ST.courierDeleteHint), tone: 'danger', confirmText: t(C.delete) }))) return;
    try { await del(`/couriers/${a.id}`); await invalidate('/couriers'); toast.success(t(ST.deleted)); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <Card>
      <CardHeader title={t(ST.couriers)} description={t(ST.couriersDesc)}
        actions={<Button size="sm" onClick={() => setEditing('new')}><Plus />{t(ST.newAccount)}</Button>} />
      <div className="p-4">
        {accounts.isLoading && <Skeleton className="h-32" />}
        {accounts.data?.length === 0 && <div className="py-10"><EmptyState icon={<Truck className="size-5" />} title={t(ST.noCouriers)} description={t(ST.noCouriersHint)} action={<Button size="sm" onClick={() => setEditing('new')}><Plus />{t(ST.addAccount)}</Button>} /></div>}
        <div className="grid gap-3 sm:grid-cols-2">
          {accounts.data?.map((a) => (
            <div key={a.id} className="rounded-lg border p-4">
              <div className="flex items-start gap-3">
                <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-primary"><Truck className="size-4" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 font-medium">{a.name}{a.isDefault && <Badge tone="green"><Star />{t(C.main)}</Badge>}{!a.active && <Badge>{t(C.inactive)}</Badge>}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {a.hasApi ? <Badge tone="blue"><Plug />{t(CR.badgeApi)}</Badge> : <Badge>{t(CR.badgeManual)}</Badge>}
                    <span>{a.providerLabel}</span>
                  </div>
                </div>
                <Button variant="ghost" size="icon-sm" onClick={() => setEditing(a)} aria-label={t(C.edit)}><Pencil /></Button>
                <Button variant="ghost" size="icon-sm" onClick={() => remove(a)} aria-label={t(C.delete)}><Trash2 className="text-muted-foreground" /></Button>
              </div>
              {Object.keys(a.credentials).length > 0 && (
                <dl className="mt-3 space-y-1 border-t pt-3 text-xs">
                  {Object.entries(a.credentials).map(([k, v]) => {
                    const f = providers.data?.find((p) => p.key === a.provider)?.fields.find((x) => x.key === k);
                    return <div key={k} className="flex justify-between gap-2"><dt className="text-muted-foreground">{f?.label ?? k}</dt><dd className="num font-medium">{v}</dd></div>;
                  })}
                </dl>
              )}
              {a.note && <p className="mt-2 text-xs text-muted-foreground">{a.note}</p>}
              {a.hasApi && <ApiRow a={a} onWebhook={() => setHookId(a.id)} />}
            </div>
          ))}
        </div>
      </div>
      <CourierDialog value={editing} providers={providers.data ?? []} onClose={() => setEditing(null)} />
      <WebhookDialog account={accounts.data?.find((a) => a.id === hookId) ?? null} provider={providers.data?.find((p) => p.key === accounts.data?.find((a) => a.id === hookId)?.provider)} onClose={() => setHookId(null)} />
    </Card>
  );
}

interface FormV { provider: string; name: string; note: string; active: boolean; isDefault: boolean; credentials: Record<string, string>; options: Record<string, string | boolean> }

/** API account: সংযোগ পরীক্ষা, শেষ খোঁজ, webhook */
function ApiRow({ a, onWebhook }: { a: CourierAccount; onWebhook: () => void }) {
  const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const test = async () => {
    setBusy(true); setRes(null);
    try {
      const r = await post<{ ok: true; balance?: number | null; info?: string | null }>(`/couriers/${a.id}/test`);
      setRes({ ok: true, text: [t(CR.testOk), r.balance != null ? t(CR.balanceX(money(r.balance))) : null, r.info].filter(Boolean).join(' · ') });
    } catch (e) { setRes({ ok: false, text: errMsg(e) }); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 space-y-2 border-t pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={test} loading={busy}>{!busy && <RefreshCw />}{t(CR.test)}</Button>
        <Button size="sm" variant="outline" onClick={onWebhook}><Webhook />{t(CR.webhook)}</Button>
        <span className="num ml-auto text-xs text-muted-foreground">{a.lastSyncAt ? t(CR.lastSyncX(dateTime(a.lastSyncAt))) : t(CR.neverSynced)}</span>
      </div>
      {res && (
        <p role="status" className={res.ok ? 'flex items-start gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400' : 'flex items-start gap-1.5 text-xs text-destructive'}>
          {res.ok ? <CheckCircle2 className="mt-px size-3.5 shrink-0" /> : <XCircle className="mt-px size-3.5 shrink-0" />}<span className="min-w-0 break-words">{!res.ok && <b>{t(CR.testFail)}: </b>}{res.text}</span>
        </p>
      )}
    </div>
  );
}

function CopyRow({ label, value, id }: { label: string; value: string; id: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input id={id} readOnly value={value} className="num min-w-0 flex-1 text-xs" onFocus={(e) => e.target.select()} />
        <Button type="button" variant="outline" onClick={() => navigator.clipboard?.writeText(value).then(() => toast.success(t(CR.copied)), () => toast.error(t(C.genericError)))}><Copy />{t(CR.copy)}</Button>
      </div>
    </div>
  );
}

function WebhookDialog({ account: a, provider, onClose }: { account: CourierAccount | null; provider?: CourierProvider; onClose: () => void }) {
  const confirm = useConfirm();
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState(false);
  const rotate = async () => {
    if (!a || !(await confirm({ title: t(CR.rotateTitle), description: t(CR.rotateDesc), tone: 'danger', confirmText: t(CR.rotateToken) }))) return;
    setBusy(true);
    try { await post(`/couriers/${a.id}/webhook-token`); await invalidate('/couriers'); toast.success(t(CR.rotated)); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={!!a} onOpenChange={(o) => !o && onClose()} title={a ? t(CR.webhookTitle(a.name)) : ''} description={t(CR.webhookWhy)}
      footer={<><Button variant="outline" className="mr-auto text-destructive" onClick={rotate} loading={busy}>{!busy && <KeyRound />}{t(CR.rotateToken)}</Button><Button onClick={onClose}>{t(C.close)}</Button></>}>
      {a && (
        <div className="space-y-4">
          {provider?.webhook && <div className="rounded-lg bg-muted/60 px-3 py-2.5 text-sm">{provider.webhook}</div>}
          {a.webhookPath ? <>
            <CopyRow id="wh-url" label={t(CR.webhookUrl)} value={window.location.origin + a.webhookPath} />
            {a.webhookToken && <CopyRow id="wh-token" label={t(CR.webhookToken)} value={a.webhookToken} />}
          </> : <p className="text-sm text-muted-foreground">{t(CR.webhookSaveFirst)}</p>}
        </div>
      )}
    </Dialog>
  );
}

function CourierDialog({ value, providers, onClose }: { value: CourierAccount | 'new' | null; providers: CourierProvider[]; onClose: () => void }) {
  const a = value && value !== 'new' ? value : null;
  const invalidate = useInvalidate();
  const form = useForm<FormV>({ defaultValues: { provider: '', name: '', note: '', active: true, isDefault: false, credentials: {}, options: {} } });
  const withDefaults = (key: string, cur?: Record<string, any>) => {
    const p = providers.find((x) => x.key === key);
    return Object.fromEntries((p?.options ?? []).map((o) => [o.key, cur?.[o.key] ?? o.default ?? (o.type === 'bool' ? false : '')]));
  };
  useEffect(() => {
    if (!value) return;
    const prov = a?.provider ?? providers[0]?.key ?? '';
    form.reset({ provider: prov, name: a?.name ?? '', note: a?.note ?? '', active: a?.active ?? true, isDefault: a?.isDefault ?? false, credentials: {}, options: withDefaults(prov, a?.options) });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const provider = providers.find((p) => p.key === form.watch('provider'));
  // নতুন account-এ courier বদলালে তার option-এর default বসাও
  useEffect(() => { if (!a && provider) form.setValue('options', withDefaults(provider.key)); }, [provider?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = form.handleSubmit(async (v) => {
    if (!v.name.trim()) return form.setError('name', { message: t(ST.accountNameRequired) });
    const creds = Object.fromEntries(Object.entries(v.credentials ?? {}).filter(([k, x]) => x?.trim() && provider?.fields.some((f) => f.key === k)));
    if (!a) for (const f of provider?.fields ?? []) if (!creds[f.key]) return form.setError(`credentials.${f.key}`, { message: t(ST.enterX(f.label)) });
    try {
      const opts = Object.fromEntries((provider?.options ?? []).map((o) => [o.key, o.type === 'bool' ? !!v.options?.[o.key] : String(v.options?.[o.key] ?? '').trim()]));
      const body = { name: v.name.trim(), note: v.note || null, active: v.active, isDefault: v.isDefault, credentials: creds, options: opts };
      if (a) await put(`/couriers/${a.id}`, body); else await post('/couriers', { ...body, provider: v.provider });
      await invalidate('/couriers');
      toast.success(t(a ? ST.updated : ST.courierAdded));
      onClose();
    } catch (e) { applyServerError(form, e); }
  });

  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()} title={t(a ? ST.editX(a.name) : ST.newCourier)}
      footer={<><Button variant="outline" onClick={onClose}>{t(C.cancel)}</Button><Button onClick={submit} loading={form.formState.isSubmitting}>{t(C.save)}</Button></>}>
      <form onSubmit={submit} className="space-y-4" noValidate autoComplete="off">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField form={form} name="provider" label={t(ST.courier)} required options={providers.map((p) => ({ value: p.key, label: p.label }))} disabled={!!a} />
          <TextField form={form} name="name" label={t(ST.accountName)} required placeholder={t(ST.accountPlaceholder)} />
        </div>
        {provider && provider.fields.length > 0 && (
          <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
            <div className="flex items-center gap-2 text-sm font-medium"><KeyRound className="size-4 text-muted-foreground" />{t(ST.apiInfo)}</div>
            {provider.fields.map((f) => {
              const err = form.formState.errors.credentials?.[f.key]?.message as string | undefined;
              return (
                <Field key={f.key} label={f.label} error={err} required={!a} hint={a ? t(ST.currentKeep(a.credentials[f.key] ?? '—')) : undefined}>
                  <Controller control={form.control} name={`credentials.${f.key}`} render={({ field }) => (
                    <Input type={f.secret ? 'password' : 'text'} autoComplete={f.secret ? 'new-password' : 'off'} className="num" value={field.value ?? ''} onChange={field.onChange} aria-invalid={!!err || undefined} />
                  )} />
                </Field>
              );
            })}
          </div>
        )}
        {provider && provider.options.length > 0 && (
          <div className="space-y-3 rounded-lg border p-4">
            <div className="flex items-center gap-2 text-sm font-medium"><Settings2 className="size-4 text-muted-foreground" />{t(CR.options)}</div>
            <div className="grid gap-3 sm:grid-cols-2">
              {provider.options.map((o) => o.type === 'bool'
                ? <SwitchField key={o.key} form={form} name={`options.${o.key}`} label={o.label} className="sm:col-span-2" />
                : o.type === 'select'
                  ? <SelectField key={o.key} form={form} name={`options.${o.key}`} label={o.label} options={(o.choices ?? []).map((c) => ({ value: c.value, label: c.label }))} />
                  : <TextField key={o.key} form={form} name={`options.${o.key}`} label={o.label} />)}
            </div>
          </div>
        )}
        {provider && !provider.api && <p className="text-sm text-muted-foreground">{t(CR.noApiHint)}</p>}
        <TextareaField form={form} name="note" label={t(C.note)} rows={2} />
        <div className="grid gap-2 sm:grid-cols-2">
          <SwitchField form={form} name="isDefault" label={t(ST.defaultAccount)} hint={t(ST.defaultAccountHint)} />
          <SwitchField form={form} name="active" label={t(C.active)} />
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
