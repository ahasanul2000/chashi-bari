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

interface Business { name: string; phone: string; email: string; address: string; website: string; logo: string | null }
interface Invoice { paperSize: 'A4' | 'A5' | 'thermal80'; footerNote: string; showSku: boolean; showCustomerPhone: boolean; showLogo: boolean }

const MAX_LOGO = 300 * 1024;
const bizSchema = z.object({
  name: z.string().trim().min(1, 'ব্যবসার নাম দিন').max(120), phone: z.string().max(40), email: z.string().max(120).refine((v) => !v || /^\S+@\S+\.\S+$/.test(v), 'Email ঠিক নেই'),
  address: z.string().max(500), website: z.string().max(200), logo: z.string().nullable(),
});
const invSchema = z.object({ paperSize: z.enum(['A4', 'A5', 'thermal80']), footerNote: z.string().max(500), showSku: z.boolean(), showCustomerPhone: z.boolean(), showLogo: z.boolean() });

export default function BusinessSettings() {
  return <div className="space-y-6"><BusinessCard /><InvoiceCard /></div>;
}

function BusinessCard() {
  const { data, isLoading } = useSetting<Business>('business');
  const invalidate = useInvalidate();
  const file = useRef<HTMLInputElement>(null);
  const form = useForm({ resolver: zodResolver(bizSchema), defaultValues: { name: '', phone: '', email: '', address: '', website: '', logo: null as string | null } });
  useEffect(() => { if (data) form.reset({ ...data, phone: data.phone ?? '', email: data.email ?? '', address: data.address ?? '', website: data.website ?? '' }); }, [data, form]);

  const submit = form.handleSubmit(async (v) => {
    try { await put('/settings/business', v); await invalidate('/settings'); toast.success('ব্যবসার তথ্য সংরক্ষণ হয়েছে'); form.reset(v); }
    catch (e) { applyServerError(form, e); }
  });
  const pick = (f?: File) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast.error('PNG, JPG বা WebP ছবি দিন');
    if (f.size > MAX_LOGO) return toast.error('Logo ৩০০KB-এর ছোট হতে হবে');
    const r = new FileReader();
    r.onload = () => form.setValue('logo', String(r.result), { shouldDirty: true });
    r.readAsDataURL(f);
  };

  if (isLoading) return <Skeleton className="h-96" />;
  return (
    <Card>
      <CardHeader title="ব্যবসার তথ্য" description="Invoice, চালান আর রিপোর্টে এগুলো দেখাবে"
        actions={<Button size="sm" onClick={submit} loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}><Save />সংরক্ষণ</Button>} />
      <form onSubmit={submit} className="grid gap-5 p-5 md:grid-cols-[9rem_1fr]" noValidate>
        <Controller control={form.control} name="logo" render={({ field }) => (
          <div>
            <button type="button" onClick={() => file.current?.click()}
              className={cn('group relative flex size-36 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed bg-muted/40 transition hover:border-primary/50', field.value && 'border-solid bg-card')}>
              {field.value ? <img src={field.value} alt="Logo" className="size-full object-contain p-2" /> : <span className="flex flex-col items-center gap-1 text-xs text-muted-foreground"><ImagePlus className="size-6" />Logo দিন</span>}
            </button>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            {field.value && <Button type="button" variant="ghost" size="sm" className="mt-1 w-36 text-muted-foreground" onClick={() => field.onChange(null)}><X />সরান</Button>}
            <p className="mt-1 w-36 text-[11px] text-muted-foreground">PNG/JPG/WebP, ৩০০KB পর্যন্ত</p>
          </div>
        )} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField form={form} name="name" label="ব্যবসার নাম" required />
          <TextField form={form} name="phone" label="ফোন" />
          <TextField form={form} name="email" label="Email" type="email" />
          <TextField form={form} name="website" label="Website / Facebook" />
          <TextareaField form={form} name="address" label="ঠিকানা" rows={2} className="sm:col-span-2" />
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
    try { await put('/settings/invoice', x); await invalidate('/settings'); toast.success('Invoice-এর ধরন সংরক্ষণ হয়েছে'); form.reset(x); }
    catch (e) { applyServerError(form, e); }
  });
  if (isLoading) return <Skeleton className="h-80" />;
  return (
    <Card>
      <CardHeader title="Invoice" description="Order-এর invoice কেমন দেখাবে — Phase 3-এ order চালু হলে কাজে লাগবে"
        actions={<Button size="sm" onClick={submit} loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}><Save />সংরক্ষণ</Button>} />
      <div className="grid gap-6 p-5 lg:grid-cols-[1fr_17rem]">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <SelectField form={form} name="paperSize" label="কাগজের মাপ" options={[{ value: 'A4', label: 'A4' }, { value: 'A5', label: 'A5 (অর্ধেক A4)' }, { value: 'thermal80', label: 'Thermal 80mm (POS printer)' }]} />
          <TextareaField form={form} name="footerNote" label="নিচের লেখা" rows={2} placeholder="যেমন: ধন্যবাদ! পণ্য পেয়ে সমস্যা হলে ৭ দিনের মধ্যে জানান।" />
          <div className="grid gap-2 sm:grid-cols-3">
            <SwitchField form={form} name="showLogo" label="Logo" />
            <SwitchField form={form} name="showSku" label="SKU" />
            <SwitchField form={form} name="showCustomerPhone" label="ক্রেতার ফোন" />
          </div>
        </form>
        {/* ছোট নমুনা */}
        <div className={cn('mx-auto w-full rounded-md border bg-white p-4 text-[10px] leading-relaxed text-neutral-800 shadow-sm', v.paperSize === 'thermal80' ? 'max-w-[11rem] font-mono' : 'max-w-[17rem]')}>
          <div className="flex items-center gap-2 border-b pb-2">
            {v.showLogo && biz.data?.logo && <img src={biz.data.logo} alt="" className="size-8 object-contain" />}
            <div><div className="text-xs font-semibold">{biz.data?.name || 'ব্যবসার নাম'}</div><div className="text-neutral-500">{biz.data?.phone}</div></div>
          </div>
          <div className="my-2 flex justify-between"><span>INV-2612-0001</span><span>09 Dec 2026</span></div>
          <div>রহিম উদ্দিন{v.showCustomerPhone && <span className="text-neutral-500"> · 017••••••21</span>}</div>
          <table className="my-2 w-full"><tbody>
            <tr><td>গাওয়া ঘি ৫০০g{v.showSku && <div className="text-neutral-400">P001-2</div>}</td><td className="text-right">2 × 800</td></tr>
          </tbody></table>
          <div className="flex justify-between border-t pt-1 font-semibold"><span>মোট</span><span>৳ 1,600</span></div>
          {v.footerNote && <div className="mt-2 border-t pt-1 text-center text-neutral-500">{v.footerNote}</div>}
        </div>
      </div>
    </Card>
  );
}
