import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Plus, Save } from 'lucide-react';
import { post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useInvalidate, useLookups, useWarehouses } from '@/lib/queries';
import { cn, money, qty, today } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Button, Card, Tip } from '@/components/ui/core';
import { ComboField, DateField, Field, MoneyField, NumberInput, SelectField, TextField, TextareaField, applyServerError } from '@/components/form';
import { VariantPicker } from '@/components/variant-picker';
import { LineError, LinesTable, lineFromHit, useLines } from '@/components/doc-lines';
import { Totals } from '@/components/common';
import { useSupplierOptions } from './Purchases';
import { SupplierDialog } from './Suppliers';

const n = (v: string) => (v === '' || isNaN(Number(v)) ? 0 : Number(v));
const money0 = z.string().refine((v) => v === '' || (!isNaN(Number(v)) && Number(v) >= 0), 'সঠিক টাকা দিন');
const schema = z.object({
  supplierId: z.string().min(1, 'Supplier বাছুন'),
  warehouseId: z.string().min(1, 'গুদাম বাছুন'),
  date: z.string().min(1, 'তারিখ দিন'),
  supplierInvoiceNo: z.string().max(60),
  discount: money0, otherCost: money0,
  note: z.string().max(1000),
  payAmount: money0, payMethodId: z.string(),
});

export default function PurchaseNew() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const { can } = useAuth();
  const invalidate = useInvalidate();
  const wh = useWarehouses({ onlyMine: true });
  const suppliers = useSupplierOptions();
  const methods = useLookups('payment_method');
  const canPay = can('suppliers.pay');
  const [newSupplier, setNewSupplier] = useState(false);
  const L = useLines();

  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { supplierId: sp.get('supplierId') ?? '', warehouseId: '', date: today(), supplierInvoiceNo: '', discount: '', otherCost: '', note: '', payAmount: '', payMethodId: '' },
  });
  useEffect(() => { if (!form.getValues('warehouseId') && wh.defaultId) form.setValue('warehouseId', wh.defaultId); }, [wh.defaultId, form]);
  useEffect(() => { if (!form.getValues('payMethodId') && methods.options[0]) form.setValue('payMethodId', methods.options[0].value); }, [methods.options, form]);
  const [discount, otherCost, payAmount] = form.watch(['discount', 'otherCost', 'payAmount']);

  const subtotal = L.lines.reduce((s, l) => s + n(l.quantity) * n(l.price), 0);
  const total = Math.max(0, subtotal - n(discount) + n(otherCost));
  const landed = (l: { quantity: string; price: string }) => {
    const q = n(l.quantity); if (!q || !subtotal) return null;
    const line = q * n(l.price);
    return (line + (line / subtotal) * (n(otherCost) - n(discount))) / q;
  };

  const submit = form.handleSubmit(async (v) => {
    if (!L.lines.length) return toast.error('কমপক্ষে একটা পণ্য দিন');
    const errs: Record<string, { quantity?: string; price?: string }> = {};
    for (const l of L.lines) {
      if (n(l.quantity) <= 0) errs[l.key] = { quantity: 'পরিমাণ দিন' };
      if (l.price === '') errs[l.key] = { ...errs[l.key], price: 'দর দিন' };
    }
    L.setErrors(errs);
    if (Object.keys(errs).length) return;
    if (n(v.discount) > subtotal) return form.setError('discount', { message: 'ছাড় পণ্যের দামের বেশি' });
    if (n(v.payAmount) > total) return form.setError('payAmount', { message: 'মোটের বেশি দেওয়া যাবে না' });
    try {
      const r = await post<{ id: number; code: string }>('/purchases', {
        supplierId: Number(v.supplierId), warehouseId: Number(v.warehouseId), date: v.date, supplierInvoiceNo: v.supplierInvoiceNo || null,
        discount: n(v.discount), otherCost: n(v.otherCost), note: v.note || null,
        items: L.lines.map((l) => ({ variantId: l.variantId, quantity: n(l.quantity), unitPrice: n(l.price) })),
        payment: canPay && n(v.payAmount) > 0 ? { amount: n(v.payAmount), methodId: v.payMethodId || null } : undefined,
      });
      await invalidate('/purchases', '/stock', '/products', '/suppliers', '/supplier-payments', '/dashboard');
      toast.success(`${r.code} — কেনা লেখা হয়েছে, stock বেড়েছে`);
      nav(`/purchases?open=${r.id}`);
    } catch (e) { if (!L.applyServer(e, 'items')) applyServerError(form, e); }
  });

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader back="/purchases" title="নতুন কেনা" description="মাল হাতে পেলে লিখুন — সাথে সাথে stock আর supplier-এর বাকি হালনাগাদ হবে"
        actions={<Button type="submit" loading={form.formState.isSubmitting}><Save />কেনা সংরক্ষণ</Button>} />

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <Card className="space-y-5 p-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <ComboField form={form} name="supplierId" label="Supplier" required options={suppliers.options} className="lg:col-span-2"
              footer={can('suppliers.create') && <Button type="button" variant="ghost" size="sm" className="w-full justify-start" onClick={() => setNewSupplier(true)}><Plus />নতুন supplier</Button>} />
            <SelectField form={form} name="warehouseId" label="কোন গুদামে এল" required options={wh.options} />
            <DateField form={form} name="date" required />
          </div>
          <Field label="পণ্য যোগ করুন">
            <VariantPicker warehouseId={form.watch('warehouseId')} showCost={can('products.cost')} autoFocus
              onPick={(h) => L.add(lineFromHit(h, h.avgCost ? String(Math.round(h.avgCost * 100) / 100) : ''))} />
          </Field>
          <LinesTable lines={L.lines} onRemove={L.remove} columns={[
            { header: 'এখন আছে', align: 'right', className: 'w-24 hidden md:table-cell', cell: (l) => <span className="inline-block pt-1.5 text-muted-foreground">{qty(l.onHand)}</span> },
            { header: 'পরিমাণ', align: 'right', className: 'w-32', cell: (l) => <><NumberInput id={`qty-${l.key}`} value={l.quantity} onChange={(v) => L.update(l.key, { quantity: v })} invalid={!!L.errors[l.key]?.quantity} suffix={l.unit ?? undefined} /><LineError msg={L.errors[l.key]?.quantity} /></> },
            { header: 'একক দর', align: 'right', className: 'w-32', cell: (l) => <><NumberInput value={l.price} prefix="৳" onChange={(v) => L.update(l.key, { price: v })} invalid={!!L.errors[l.key]?.price} /><LineError msg={L.errors[l.key]?.price} /></> },
            {
              header: 'মোট', align: 'right', className: 'w-32',
              cell: (l) => {
                const lc = landed(l);
                const showLanded = lc != null && Math.abs(lc - n(l.price)) > 0.005;
                return (
                  <div className="pt-1.5">
                    <div className="font-medium">{money(n(l.quantity) * n(l.price))}</div>
                    {showLanded && <Tip content="গাড়িভাড়া/ছাড় ভাগ করে প্রতি এককের আসল খরচ"><div className="text-xs text-muted-foreground">আসল {money(lc)}</div></Tip>}
                  </div>
                );
              },
            },
          ]} />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField form={form} name="supplierInvoiceNo" label="Supplier-এর চালান নম্বর" placeholder="ঐচ্ছিক" />
            <TextareaField form={form} name="note" label="নোট" rows={1} placeholder="ঐচ্ছিক" />
          </div>
        </Card>

        <div className="space-y-4 xl:sticky xl:top-4 xl:self-start">
          <Card className="space-y-4 p-5">
            <h3 className="font-semibold">হিসাব</h3>
            <div className="grid grid-cols-2 gap-3">
              <MoneyField form={form} name="discount" label="ছাড়" />
              <MoneyField form={form} name="otherCost" label="গাড়িভাড়া / অন্যান্য" />
            </div>
            <Totals rows={[
              { label: `পণ্যের দাম (${L.lines.length}টা)`, value: subtotal },
              ...(n(discount) ? [{ label: 'ছাড়', value: n(discount), negative: true }] : []),
              ...(n(otherCost) ? [{ label: 'গাড়িভাড়া / অন্যান্য', value: n(otherCost) }] : []),
              { label: 'মোট', value: total, strong: true },
            ]} />
          </Card>
          {canPay && (
            <Card className="space-y-4 p-5">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">এখনই টাকা দিলেন?</h3>
                {total > 0 && <Button type="button" variant="link" size="sm" onClick={() => form.setValue('payAmount', String(Math.round(total * 100) / 100))}>পুরোটা</Button>}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <MoneyField form={form} name="payAmount" label="টাকা" />
                <SelectField form={form} name="payMethodId" label="কীভাবে" options={methods.options} />
              </div>
              <div className={cn('flex items-center justify-between rounded-lg px-3 py-2 text-sm', total - n(payAmount) > 0 ? 'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200' : 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200')}>
                <span>বাকি থাকবে</span><span className="num font-semibold">{money(Math.max(0, total - n(payAmount)))}</span>
              </div>
            </Card>
          )}
        </div>
      </div>
      <SupplierDialog open={newSupplier} onOpenChange={setNewSupplier} onSaved={(s) => { form.setValue('supplierId', String(s.id)); form.clearErrors('supplierId'); }} />
    </form>
  );
}
