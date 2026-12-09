import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Ban, Loader2, Phone, Plus, RefreshCw, Save, ShieldAlert, Sparkles, UserCheck, UserPlus } from 'lucide-react';
import { apiError, get, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAccounts, useInvalidate, useLookups, useWarehouses, useZones, zoneCharge } from '@/lib/queries';
import type { Customer, Order } from '@/lib/types';
import { cn, date, enDigits, money, qty, today } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, Checkbox, Input, Kbd, Skeleton } from '@/components/ui/core';
import { DateField, Field, FormSection, MoneyField, NumberInput, SelectField, TextField, TextareaField, applyServerError } from '@/components/form';
import { VariantPicker } from '@/components/variant-picker';
import { LineError, LinesTable, lineFromHit, useLines, type Line } from '@/components/doc-lines';
import { Totals } from '@/components/common';
import { PaymentsEditor, payLinesToApi, payTotal, type PayLine } from '@/components/sales';
import { EDITABLE } from './OrderSheet';
import { Warn } from './dialogs';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { SA } from '@/i18n/sales';
import { OR } from '@/i18n/orders';

const n = (v: string) => (v === '' || isNaN(Number(v)) ? 0 : Number(v));
const r2 = (v: number) => Math.round(v * 100) / 100;
/** বাংলা সংখ্যা, স্পেস, +880 — সব বাদ দিয়ে 01XXXXXXXXX */
export const normPhone = (v: string) => {
  let d = enDigits(v ?? '').replace(/\D/g, '');
  if (d.startsWith('880')) d = d.slice(2);
  return d;
};
const money0 = z.string().refine((v) => v === '' || (!isNaN(Number(v)) && Number(v) >= 0), zm(OR.validMoney));
const schema = z.object({
  phone: z.string().transform(normPhone).refine((v) => /^01\d{9}$/.test(v), zm(OR.phoneInvalid)),
  name: z.string().trim().min(1, zm(OR.nameRequired)).max(120),
  address: z.string().trim().min(1, zm(OR.addressRequired)).max(1000),
  district: z.string().max(60),
  sourceId: z.string(),
  warehouseId: z.string().min(1, zm(OR.warehouseRequired)),
  date: z.string().min(1, zm(OR.dateRequired)),
  zoneId: z.string(),
  deliveryCharge: money0,
  discount: money0,
  note: z.string().max(1000),
  confirm: z.boolean(),
});
type FormIn = z.input<typeof schema>;
const FIELD_MAP: Record<string, keyof FormIn> = { 'customer.name': 'name', 'customer.phone': 'phone', 'customer.address': 'address', 'customer.district': 'district' };

export default function OrderForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const editId = id ? Number(id) : null;
  const nav = useNavigate();
  const { can } = useAuth();
  const invalidate = useInvalidate();
  const wh = useWarehouses({ onlyMine: true });
  const zones = useZones();
  const sources = useLookups('order_source');
  const accounts = useAccounts();
  const canDiscount = can('sales.discount');
  const canPay = can('customers.pay');
  const L = useLines();
  /** variantId → ওজন (গ্রাম) ও এখন বিক্রিযোগ্য stock */
  const [meta, setMeta] = useState<Record<number, { w: number | null; avail?: number }>>({});
  const [manualCharge, setManualCharge] = useState(!!editId);
  const [pays, setPays] = useState<PayLine[]>([]);
  const phoneId = useId();

  const existing = useQuery({ queryKey: ['/orders', editId], queryFn: () => get<Order>(`/orders/${editId}`), enabled: !!editId });
  const o = existing.data;

  const form = useForm<FormIn, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { phone: enDigits(sp.get('phone') ?? ''), name: '', address: '', district: '', sourceId: '', warehouseId: '', date: today(), zoneId: '', deliveryCharge: '', discount: '', note: '', confirm: true },
  });

  // নতুন: ডিফল্ট গুদাম ও এলাকা
  useEffect(() => { if (!editId && !form.getValues('warehouseId') && wh.defaultId) form.setValue('warehouseId', wh.defaultId); }, [wh.defaultId, editId, form]);
  useEffect(() => { if (!editId && !form.getValues('zoneId') && zones.defaultId) form.setValue('zoneId', zones.defaultId); }, [zones.defaultId, editId, form]);

  // বদলানো: পুরনো অর্ডার বসানো
  const loadedFor = useRef<number | null>(null);
  const filledFor = useRef('');
  useEffect(() => {
    if (!o || loadedFor.current === o.id) return;
    loadedFor.current = o.id;
    form.reset({
      phone: o.customerPhone ?? '', name: o.customerName ?? '', address: o.address ?? '', district: o.district ?? '',
      sourceId: o.source ? String(o.source.id) : '', warehouseId: String(o.warehouse.id), date: o.date, zoneId: o.zone ? String(o.zone.id) : '',
      deliveryCharge: o.deliveryCharge ? String(o.deliveryCharge) : '', discount: o.discount ? String(o.discount) : '', note: o.note ?? '', confirm: false,
    });
    L.setLines((o.items ?? []).map((i): Line => ({
      key: `${i.variant.id}-${i.id}`, variantId: i.variant.id, productName: i.variant.productName, variantName: i.variant.name, sku: i.variant.sku, unit: null,
      onHand: 0, sellPrice: i.variant.sellPrice, quantity: String(i.quantity), price: String(i.unitPrice),
    })));
    setMeta(Object.fromEntries((o.items ?? []).map((i) => [i.variant.id, { w: i.variant.weightGrams }])));
    filledFor.current = normPhone(o.customerPhone ?? '');
  }, [o]); // eslint-disable-line react-hooks/exhaustive-deps

  // প্রথম payment line-এর account ডিফল্ট
  const addAdvance = () => setPays([{ accountId: accounts.defaultId, amount: '' }]);

  /* ───── ফোন দিয়ে customer খোঁজা ───── */
  const phone = normPhone(form.watch('phone'));
  const validPhone = /^01\d{9}$/.test(phone);
  const lookup = useQuery({
    queryKey: ['/customers', 'by-phone', phone],
    queryFn: () => get<Customer | null>(`/customers/by-phone/${phone}`),
    enabled: validPhone && can('customers.view'), staleTime: 30_000, retry: false,
  });
  const found = validPhone && lookup.data && normPhone(lookup.data.phone ?? '') === phone ? lookup.data : null;
  useEffect(() => {
    if (!found || filledFor.current === phone) return;
    filledFor.current = phone;
    const fill = (k: 'name' | 'address' | 'district' | 'sourceId', v: string | null | undefined) => {
      if (v && (!form.getValues(k) || !form.getFieldState(k).isDirty)) form.setValue(k, v, { shouldValidate: form.formState.isSubmitted });
    };
    fill('name', found.name); fill('address', found.address); fill('district', found.district); fill('sourceId', found.source ? String(found.source.id) : '');
  }, [found, phone, form]);

  /* ───── হিসাব ───── */
  const [zoneId, deliveryCharge, discount, warehouseId] = form.watch(['zoneId', 'deliveryCharge', 'discount', 'warehouseId']);
  const zone = zones.list.find((z) => String(z.id) === zoneId);
  const weight = L.lines.reduce((s, l) => s + n(l.quantity) * (meta[l.variantId]?.w ?? 0), 0);
  const autoCharge = zoneCharge(zone, weight);
  // হাতে delivery charge লিখলে আর auto বদলাবে না
  useEffect(() => {
    const sub = form.watch((_, info) => { if (info.name === 'deliveryCharge' && info.type === 'change') setManualCharge(true); });
    return () => sub.unsubscribe();
  }, [form]);
  useEffect(() => { if (!manualCharge) form.setValue('deliveryCharge', autoCharge ? String(autoCharge) : ''); }, [autoCharge, manualCharge, form]);
  const subtotal = r2(L.lines.reduce((s, l) => s + n(l.quantity) * n(l.price), 0));
  const total = r2(Math.max(0, subtotal + n(deliveryCharge) - n(discount)));
  const advance = editId ? o?.paid ?? 0 : payTotal(pays);
  const cod = Math.max(0, r2(total - advance));
  const missingWeight = L.lines.some((l) => n(l.quantity) > 0 && !meta[l.variantId]?.w);

  /* ───── সেভ ───── */
  const submit = form.handleSubmit(async (v) => {
    if (!L.lines.length) return void toast.error(t(C.needOneLine));
    const errs: Record<string, { quantity?: string; price?: string }> = {};
    for (const l of L.lines) {
      if (n(l.quantity) <= 0) errs[l.key] = { quantity: t(C.enterQty) };
      if (l.price === '') errs[l.key] = { ...errs[l.key], price: t(OR.enterPrice) };
    }
    L.setErrors(errs);
    if (Object.keys(errs).length) return;
    if (n(v.discount) > subtotal) return void form.setError('discount', { message: t(OR.discountTooBig) });
    if (!editId && payTotal(pays) > total) return void toast.error(t(OR.advanceTooBig));
    const body = {
      date: v.date, warehouseId: Number(v.warehouseId),
      customer: { name: v.name.trim(), phone: v.phone, address: v.address.trim(), district: v.district.trim() || null },
      sourceId: v.sourceId ? Number(v.sourceId) : null, zoneId: v.zoneId ? Number(v.zoneId) : null,
      items: L.lines.map((l) => ({ variantId: l.variantId, quantity: n(l.quantity), unitPrice: n(l.price) })),
      deliveryCharge: n(v.deliveryCharge), discount: n(v.discount), note: v.note.trim() || null,
    };
    try {
      const r = editId
        ? await put<{ id: number; code: string }>(`/orders/${editId}`, body)
        : await post<{ id: number; code: string }>('/orders', { ...body, channel: 'online', confirm: v.confirm, payments: canPay ? payLinesToApi(pays) : undefined });
      await invalidate('/orders', '/dashboard', '/stock', '/accounts', '/customers', '/customer-payments');
      toast.success(t(editId ? OR.updatedToast(r.code) : OR.savedToast(r.code)));
      nav(`/orders?open=${r.id ?? editId}`);
    } catch (e) {
      if (L.applyServer(e, 'items')) return;
      const err = apiError(e);
      const issues = err.issues ?? (err.field ? [{ field: err.field, message: err.message }] : []);
      const mapped = issues.filter((i) => FIELD_MAP[i.field]);
      if (mapped.length) mapped.forEach((i, k) => form.setError(FIELD_MAP[i.field], { type: 'server', message: i.message }, { shouldFocus: k === 0 }));
      else applyServerError(form, e);
    }
  });

  // Ctrl/Cmd + Enter = সেভ
  const submitRef = useRef(submit); submitRef.current = submit;
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submitRef.current(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const phoneErr = form.formState.errors.phone?.message;
  const phoneReg = form.register('phone');
  const locked = !!o && !EDITABLE.includes(o.status);
  const whOptions = useMemo(() => (o && !wh.options.some((w) => w.value === String(o.warehouse.id)) ? [{ value: String(o.warehouse.id), label: o.warehouse.name }, ...wh.options] : wh.options), [o, wh.options]);
  const saving = form.formState.isSubmitting;

  if (editId && (existing.isLoading || !o)) {
    return (
      <>
        <PageHeader back="/orders" title={t(OR.title)} />
        {existing.error ? <Warn>{t(OR.printError)}</Warn> : <div className="grid gap-6 xl:grid-cols-[1fr_22rem]"><Skeleton className="h-[32rem]" /><Skeleton className="h-72" /></div>}
      </>
    );
  }

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader back={editId ? `/orders?open=${editId}` : '/orders'} title={editId && o ? t(OR.editTitle(o.code)) : t(OR.newOrder)} description={t(editId ? OR.editSubtitle : OR.newSubtitle)}
        actions={<Button type="submit" loading={saving} disabled={locked}><Save />{t(editId ? OR.saveChanges : OR.saveOrder)}</Button>} />
      {locked && <Warn className="mb-4">{t(OR.notEditable)}</Warn>}

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <Card className="min-w-0 px-5 py-6">
          <FormSection title={t(OR.secCustomer)} description={t(OR.secCustomerDesc)}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t(OR.phone)} htmlFor={phoneId} required error={phoneErr}
                action={lookup.isFetching ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />{t(OR.looking)}</span> : undefined}>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input id={phoneId} type="tel" inputMode="tel" placeholder="01XXXXXXXXX" autoFocus={!editId} autoComplete="off" className="num pl-9 text-base sm:text-sm"
                    aria-invalid={!!phoneErr || undefined} {...phoneReg} onChange={(e) => { e.target.value = enDigits(e.target.value); return phoneReg.onChange(e); }} />
                </div>
              </Field>
              <TextField form={form} name="name" label={t(OR.name)} required autoComplete="off" />
            </div>
            {validPhone && !lookup.isFetching && lookup.isFetched && <CustomerCard c={found} />}
            <TextareaField form={form} name="address" label={t(OR.address)} required rows={2} placeholder={t(OR.addressPh)} />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField form={form} name="district" label={t(OR.district)} placeholder={t(OR.districtPh)} />
              <SelectField form={form} name="sourceId" label={t(OR.source)} options={sources.options} clearable placeholder={t(C.optional)} />
            </div>
          </FormSection>

          <FormSection title={t(OR.secProducts)} stacked>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField form={form} name="warehouseId" label={t(C.warehouse)} required options={whOptions} disabled={whOptions.length <= 1 && !!warehouseId} />
              <DateField form={form} name="date" required />
            </div>
            <Field label={t(C.addProducts)}>
              <VariantPicker warehouseId={warehouseId}
                onPick={(h) => {
                  setMeta((m) => ({ ...m, [h.id]: { w: h.weightGrams ?? null, avail: h.available } }));
                  L.add({ ...lineFromHit(h, String(h.sellPrice)), quantity: '1' });
                }} />
            </Field>
            <LinesTable lines={L.lines} onRemove={L.remove} columns={[
              {
                header: t(OR.inStock), align: 'right', className: 'w-20 hidden md:table-cell',
                cell: (l) => { const a = meta[l.variantId]?.avail; return <span className={cn('inline-block pt-1.5', a != null && a <= 0 ? 'text-destructive' : 'text-muted-foreground')}>{a == null ? '—' : qty(a)}</span>; },
              },
              {
                header: t(C.quantity), align: 'right', className: 'w-28',
                cell: (l) => {
                  const a = meta[l.variantId]?.avail;
                  const over = !editId && a != null && n(l.quantity) > a;
                  return <>
                    <NumberInput id={`qty-${l.key}`} value={l.quantity} onChange={(v) => L.update(l.key, { quantity: v })} invalid={!!L.errors[l.key]?.quantity} suffix={l.unit ?? undefined} />
                    <LineError msg={L.errors[l.key]?.quantity} />
                    {over && !L.errors[l.key]?.quantity && <p className="mt-1 text-left text-xs text-amber-700 dark:text-amber-400">{t(OR.overStock(qty(a)))}</p>}
                  </>;
                },
              },
              {
                header: t(OR.unitPrice), align: 'right', className: 'w-32',
                cell: (l) => <>
                  <NumberInput value={l.price} prefix="৳" onChange={(v) => L.update(l.key, { price: v })} invalid={!!L.errors[l.key]?.price} disabled={!canDiscount} />
                  <LineError msg={L.errors[l.key]?.price} />
                </>,
              },
              { header: t(C.total), align: 'right', className: 'w-28', cell: (l) => <span className="inline-block pt-1.5 font-medium">{money(n(l.quantity) * n(l.price))}</span> },
            ]} />
            {!canDiscount && L.lines.length > 0 && <p className="text-xs text-muted-foreground">{t(OR.priceLocked)}</p>}
          </FormSection>

          <FormSection title={t(OR.secDelivery)}>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField form={form} name="zoneId" label={t(OR.zone)} options={zones.options} clearable placeholder={t(OR.noZone)} />
              <div>
                <MoneyField form={form} name="deliveryCharge" label={t(SA.deliveryCharge)} />
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  {manualCharge ? <>
                    <span>{t(OR.manualCharge)}</span>
                    <Button type="button" variant="link" size="sm" className="h-auto text-xs" onClick={() => setManualCharge(false)}><RefreshCw className="size-3" />{t(OR.resetAuto)} ({money(autoCharge)})</Button>
                  </> : <span className="inline-flex items-center gap-1"><Sparkles className="size-3 text-primary" />{t(OR.autoCharge)}</span>}
                  {weight > 0 && <span className="num">· {t(OR.weightX(String(Math.round(weight / 100) / 10)))}{missingWeight ? '+' : ''}</span>}
                </div>
              </div>
            </div>
            <TextareaField form={form} name="note" label={t(C.note)} rows={2} placeholder={t(OR.orderNotePh)} />
          </FormSection>
        </Card>

        <div className="space-y-4 xl:sticky xl:top-4 xl:self-start">
          <Card className="space-y-4 p-5">
            <h3 className="font-semibold">{t(OR.summary)}</h3>
            {(canDiscount || n(discount) > 0) && <MoneyField form={form} name="discount" label={t(SA.discount)} disabled={!canDiscount} />}
            <Totals rows={[
              { label: t(OR.itemsN2(L.lines.length)), value: subtotal },
              { label: t(SA.deliveryCharge), value: n(deliveryCharge) },
              ...(n(discount) ? [{ label: t(SA.discount), value: n(discount), negative: true }] : []),
              { label: t(SA.total), value: total, strong: true },
              ...(advance ? [{ label: t(OR.advance), value: advance, tone: 'green' as const, negative: true }] : []),
            ]} />
            <div className="flex items-center justify-between rounded-lg bg-primary/10 px-3 py-3">
              <span className="text-sm font-medium">{t(OR.codBig)}</span>
              <span className="num text-xl font-bold text-primary">{money(cod)}</span>
            </div>
          </Card>

          {!editId && canPay && (
            <Card className="space-y-3 p-5">
              <div>
                <h3 className="font-semibold">{t(OR.advanceSection)}</h3>
                <p className="mt-1 text-xs text-muted-foreground">{t(OR.advanceHint)}</p>
              </div>
              {pays.length ? <PaymentsEditor value={pays} onChange={setPays} max={total} />
                : <Button type="button" variant="outline" size="sm" onClick={addAdvance}><Plus />{t(OR.addAdvance)}</Button>}
            </Card>
          )}

          <Card className="space-y-4 p-5">
            {!editId && (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={form.watch('confirm')} onCheckedChange={(v) => form.setValue('confirm', v === true)} />
                {t(OR.confirmNow)}
              </label>
            )}
            <Button type="submit" className="w-full" size="lg" loading={saving} disabled={locked}><Save />{t(editId ? OR.saveChanges : OR.saveOrder)}</Button>
            <p className="hidden text-center text-xs text-muted-foreground sm:block"><Kbd>Ctrl</Kbd> + <Kbd>Enter</Kbd> {t(OR.shortcutHint)}</p>
          </Card>
        </div>
      </div>
    </form>
  );
}

function CustomerCard({ c }: { c: Customer | null | undefined }) {
  if (!c) return <div className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground"><UserPlus className="size-4" />{t(OR.newCustomer)}</div>;
  const st = c.stats;
  return (
    <div className="space-y-2">
      {c.blacklisted && <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive"><Ban className="mt-0.5 size-4 shrink-0" />{t(OR.blacklistWarn)}</div>}
      <div className={cn('rounded-lg border px-3 py-2.5', st?.risky ? 'border-amber-300/70 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/30' : 'bg-muted/40')}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <UserCheck className="size-4 text-primary" />
          <span className="font-medium">{t(OR.returning)}</span>
          <span className="num text-xs text-muted-foreground">{c.code}</span>
          {st?.risky && <Badge tone="amber"><ShieldAlert />{t(SA.risky)}</Badge>}
          {c.customerType && <Badge tone="outline">{c.customerType.label}</Badge>}
          {st?.lastOrder && <span className="ml-auto text-xs text-muted-foreground">{t(OR.lastOrderX(date(st.lastOrder)))}</span>}
        </div>
        {st && (
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label={t(OR.statOrders)} value={st.orders} />
            <Stat label={t(OR.statDelivered)} value={st.delivered} tone="green" />
            <Stat label={t(OR.statReturned)} value={st.returned} tone={st.returned ? 'red' : undefined} />
            <Stat label={t(OR.statSpent)} value={money(st.spent)} />
          </div>
        )}
        {st?.risky && <p className="mt-2 text-xs font-medium text-amber-800 dark:text-amber-300">{t(SA.riskHint(st.returned))}</p>}
      </div>
    </div>
  );
}

const Stat = ({ label, value, tone }: { label: string; value: React.ReactNode; tone?: 'green' | 'red' }) => (
  <div className="rounded-md bg-card px-2 py-1.5">
    <div className="text-[11px] text-muted-foreground">{label}</div>
    <div className={cn('num text-sm font-semibold', tone === 'green' && 'text-emerald-700 dark:text-emerald-400', tone === 'red' && 'text-destructive')}>{value}</div>
  </div>
);
