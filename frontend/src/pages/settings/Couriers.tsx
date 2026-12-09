import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import { toast } from 'sonner';
import { KeyRound, Pencil, Plus, Star, Trash2, Truck } from 'lucide-react';
import { del, errMsg, get, post, put } from '@/lib/api';
import { useInvalidate } from '@/lib/queries';
import type { CourierAccount, CourierProvider } from '@/lib/types';
import { Badge, Button, Card, CardHeader, Input, Skeleton } from '@/components/ui/core';
import { Dialog, useConfirm } from '@/components/ui/overlay';
import { Field, SelectField, SwitchField, TextField, TextareaField, applyServerError } from '@/components/form';
import { EmptyState } from '@/components/data-table';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { ST } from '@/i18n/admin';

export default function CouriersSettings() {
  const providers = useQuery({ queryKey: ['/couriers/providers'], queryFn: () => get<CourierProvider[]>('/couriers/providers'), staleTime: Infinity });
  const accounts = useQuery({ queryKey: ['/couriers'], queryFn: () => get<CourierAccount[]>('/couriers') });
  const [editing, setEditing] = useState<CourierAccount | 'new' | null>(null);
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
                  <div className="text-xs text-muted-foreground">{a.providerLabel}</div>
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
            </div>
          ))}
        </div>
      </div>
      <CourierDialog value={editing} providers={providers.data ?? []} onClose={() => setEditing(null)} />
    </Card>
  );
}

interface FormV { provider: string; name: string; note: string; active: boolean; isDefault: boolean; credentials: Record<string, string> }

function CourierDialog({ value, providers, onClose }: { value: CourierAccount | 'new' | null; providers: CourierProvider[]; onClose: () => void }) {
  const a = value && value !== 'new' ? value : null;
  const invalidate = useInvalidate();
  const form = useForm<FormV>({ defaultValues: { provider: '', name: '', note: '', active: true, isDefault: false, credentials: {} } });
  useEffect(() => { if (value) form.reset({ provider: a?.provider ?? providers[0]?.key ?? '', name: a?.name ?? '', note: a?.note ?? '', active: a?.active ?? true, isDefault: a?.isDefault ?? false, credentials: {} }); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const provider = providers.find((p) => p.key === form.watch('provider'));

  const submit = form.handleSubmit(async (v) => {
    if (!v.name.trim()) return form.setError('name', { message: t(ST.accountNameRequired) });
    const creds = Object.fromEntries(Object.entries(v.credentials ?? {}).filter(([k, x]) => x?.trim() && provider?.fields.some((f) => f.key === k)));
    if (!a) for (const f of provider?.fields ?? []) if (!creds[f.key]) return form.setError(`credentials.${f.key}`, { message: t(ST.enterX(f.label)) });
    try {
      const body = { name: v.name.trim(), note: v.note || null, active: v.active, isDefault: v.isDefault, credentials: creds };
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
