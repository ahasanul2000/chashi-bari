import { useEffect, useRef } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { ImagePlus, Save, X } from 'lucide-react';
import { put } from '@/lib/api';
import { useInvalidate, useSetting } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Button, Card, CardHeader, Skeleton } from '@/components/ui/core';
import { SelectField, SwitchField, TextField, TextareaField, applyServerError } from '@/components/form';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { ST } from '@/i18n/admin';
import { OrderRulesCard } from './OrderRules';
import { useAuth } from '@/lib/auth';

interface Business { name: string; phone: string; email: string; address: string; website: string; logo: string | null }
interface Invoice { paperSize: 'A4' | 'A5' | 'thermal80'; footerNote: string; showSku: boolean; showCustomerPhone: boolean; showLogo: boolean }

const MAX_LOGO = 300 * 1024;
const bizSchema = z.object({
  name: z.string().trim().min(1, zm(ST.businessNameRequired)).max(120), phone: z.string().max(40), email: z.string().max(120).refine((v) => !v || /^\S+@\S+\.\S+$/.test(v), zm(ST.emailInvalid)),
  address: z.string().max(500), website: z.string().max(200), logo: z.string().nullable(),
});
const invSchema = z.object({ paperSize: z.enum(['A4', 'A5', 'thermal80']), footerNote: z.string().max(500), showSku: z.boolean(), showCustomerPhone: z.boolean(), showLogo: z.boolean() });

export default function BusinessSettings() {
  const { can } = useAuth();
  return <div className="space-y-6"><BusinessCard />{can('settings.business') && <OrderRulesCard />}<InvoiceCard /></div>;
}

function BusinessCard() {
  const { data, isLoading } = useSetting<Business>('business');
  const invalidate = useInvalidate();
  const file = useRef<HTMLInputElement>(null);
  const form = useForm({ resolver: zodResolver(bizSchema), defaultValues: { name: '', phone: '', email: '', address: '', website: '', logo: null as string | null } });
  useEffect(() => { if (data) form.reset({ ...data, phone: data.phone ?? '', email: data.email ?? '', address: data.address ?? '', website: data.website ?? '' }); }, [data, form]);

  const submit = form.handleSubmit(async (v) => {
    try { await put('/settings/business', v); await invalidate('/settings'); toast.success(t(ST.businessSaved)); form.reset(v); }
    catch (e) { applyServerError(form, e); }
  });
  const pick = (f?: File) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast.error(t(ST.logoType));
    if (f.size > MAX_LOGO) return toast.error(t(ST.logoSize));
    const r = new FileReader();
    r.onload = () => form.setValue('logo', String(r.result), { shouldDirty: true });
    r.readAsDataURL(f);
  };

  if (isLoading) return <Skeleton className="h-96" />;
  return (
    <Card>
      <CardHeader title={t(ST.businessInfo)} description={t(ST.businessInfoDesc)}
        actions={<Button size="sm" onClick={submit} loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}><Save />{t(C.save)}</Button>} />
      <form onSubmit={submit} className="grid gap-5 p-5 md:grid-cols-[9rem_1fr]" noValidate>
        <Controller control={form.control} name="logo" render={({ field }) => (
          <div>
            <button type="button" onClick={() => file.current?.click()}
              className={cn('group relative flex size-36 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed bg-muted/40 transition hover:border-primary/50', field.value && 'border-solid bg-card')}>
              {field.value ? <img src={field.value} alt="Logo" className="size-full object-contain p-2" /> : <span className="flex flex-col items-center gap-1 text-xs text-muted-foreground"><ImagePlus className="size-6" />{t(ST.addLogo)}</span>}
            </button>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            {field.value && <Button type="button" variant="ghost" size="sm" className="mt-1 w-36 text-muted-foreground" onClick={() => field.onChange(null)}><X />{t(C.remove)}</Button>}
            <p className="mt-1 w-36 text-[11px] text-muted-foreground">{t(ST.logoHint)}</p>
          </div>
        )} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField form={form} name="name" label={t(ST.businessName)} required />
          <TextField form={form} name="phone" label={t(C.phone)} />
          <TextField form={form} name="email" label={t(ST.email)} type="email" />
          <TextField form={form} name="website" label={t(ST.website)} />
          <TextareaField form={form} name="address" label={t(C.address)} rows={2} className="sm:col-span-2" />
        </div>
        <button type="submit" hidden />
      </form>
    </Card>
  );
}

function InvoiceCard() {
  const { data, isLoading } = useSetting<Invoice>('invoice');
  const biz = useSetting<Business>('business');
  const invalidate = useInvalidate();
  const form = useForm({ resolver: zodResolver(invSchema), defaultValues: { paperSize: 'A5' as Invoice['paperSize'], footerNote: '', showSku: true, showCustomerPhone: true, showLogo: true } });
  useEffect(() => { if (data) form.reset({ ...data, footerNote: data.footerNote ?? '' }); }, [data, form]);
  const v = form.watch();
  const submit = form.handleSubmit(async (x) => {
    try { await put('/settings/invoice', x); await invalidate('/settings'); toast.success(t(ST.invoiceSaved)); form.reset(x); }
    catch (e) { applyServerError(form, e); }
  });
  if (isLoading) return <Skeleton className="h-80" />;
  return (
    <Card>
      <CardHeader title={t(ST.invoice)} description={t(ST.invoiceDesc)}
        actions={<Button size="sm" onClick={submit} loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}><Save />{t(C.save)}</Button>} />
      <div className="grid gap-6 p-5 lg:grid-cols-[1fr_17rem]">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <SelectField form={form} name="paperSize" label={t(ST.paperSize)} options={[{ value: 'A4', label: 'A4' }, { value: 'A5', label: t(ST.paperA5) }, { value: 'thermal80', label: 'Thermal 80mm (POS printer)' }]} />
          <TextareaField form={form} name="footerNote" label={t(ST.footerNote)} rows={2} placeholder={t(ST.footerPlaceholder)} />
          <div className="grid gap-2 sm:grid-cols-3">
            <SwitchField form={form} name="showLogo" label={t(ST.showLogo)} />
            <SwitchField form={form} name="showSku" label={t(ST.showSku)} />
            <SwitchField form={form} name="showCustomerPhone" label={t(ST.customerPhone)} />
          </div>
        </form>
        {/* ছোট নমুনা */}
        <div className={cn('mx-auto w-full rounded-md border bg-white p-4 text-[10px] leading-relaxed text-neutral-800 shadow-sm', v.paperSize === 'thermal80' ? 'max-w-[11rem] font-mono' : 'max-w-[17rem]')}>
          <div className="flex items-center gap-2 border-b pb-2">
            {v.showLogo && biz.data?.logo && <img src={biz.data.logo} alt="" className="size-8 object-contain" />}
            <div><div className="text-xs font-semibold">{biz.data?.name || t(ST.businessName)}</div><div className="text-neutral-500">{biz.data?.phone}</div></div>
          </div>
          <div className="my-2 flex justify-between"><span>INV-2612-0001</span><span>09 Dec 2026</span></div>
          <div>{t(ST.sampleCustomer)}{v.showCustomerPhone && <span className="text-neutral-500"> · 017••••••21</span>}</div>
          <table className="my-2 w-full"><tbody>
            <tr><td>{t(ST.sampleItem)}{v.showSku && <div className="text-neutral-400">P001-2</div>}</td><td className="text-right">2 × 800</td></tr>
          </tbody></table>
          <div className="flex justify-between border-t pt-1 font-semibold"><span>{t(C.total)}</span><span>৳ 1,600</span></div>
          {v.footerNote && <div className="mt-2 border-t pt-1 text-center text-neutral-500">{v.footerNote}</div>}
        </div>
      </div>
    </Card>
  );
}
