import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Ban, MoreHorizontal, Plus } from 'lucide-react';
import { get, post, type Page } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useInvalidate, useLookups } from '@/lib/queries';
import type { Purchase, Supplier, SupplierPayment } from '@/lib/types';
import { date, money, today } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Badge, Button } from '@/components/ui/core';
import { Combobox } from '@/components/ui/combobox';
import { Dialog, Menu, MenuContent, MenuItem, MenuTrigger, useConfirm } from '@/components/ui/overlay';
import { DataTable, TableToolbar, fetchAllPages, useListState, useServerList, type Column } from '@/components/data-table';
import { ComboField, DateField, MoneyField, SelectField, TextareaField, applyServerError } from '@/components/form';
import { Code, Muted } from '@/components/common';
import { DateRange } from '../stock/Stock';
import { useSupplierOptions } from './Purchases';

export default function SupplierPayments() {
  const [sp, setSp] = useSearchParams();
  const [creating, setCreating] = useState(sp.get('new') === '1');
  const state = useListState({ defaultSort: 'date:desc', filterKeys: ['supplierId', 'from', 'to'] });
  const { data, isLoading, isFetching, error } = useServerList<SupplierPayment>('/supplier-payments', state);
  const suppliers = useSupplierOptions();
  useEffect(() => { if (sp.get('new')) setSp((p) => { const n = new URLSearchParams(p); n.delete('new'); return n; }, { replace: true }); }, [sp, setSp]);

  return (
    <>
      <PageHeader title="Supplier পরিশোধ" description="Supplier-কে দেওয়া সব টাকার হিসাব"
        actions={<Can perm="suppliers.pay"><Button onClick={() => setCreating(true)}><Plus />টাকা দিন</Button></Can>} />
      <PaymentsTable state={state} data={data} loading={isLoading} fetching={isFetching} error={error}
        toolbar={<TableToolbar state={state} searchPlaceholder="নম্বর বা supplier…" filters={<>
          <Combobox value={state.filters.supplierId} onChange={(v) => state.setFilter('supplierId', v)} options={suppliers.all.map((s) => ({ value: String(s.id), label: s.name }))} placeholder="সব supplier" clearable className="w-44" />
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
        </>} />} />
      <PaymentDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

export function PaymentsTable({ state, data, loading, fetching, error, toolbar, hideSupplier }: {
  state: ReturnType<typeof useListState>; data?: Page<SupplierPayment>; loading: boolean; fetching: boolean; error: unknown; toolbar?: React.ReactNode; hideSupplier?: boolean;
}) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const voidPay = useAction(({ id, reason }: { id: number; reason: string }) => post(`/supplier-payments/${id}/void`, { reason }), {
    invalidate: ['/supplier-payments', '/suppliers', '/purchases', '/dashboard'], success: 'পরিশোধ বাতিল হয়েছে',
  });
  const columns: Column<SupplierPayment>[] = [
    { id: 'code', header: 'নম্বর', fixed: true, cell: (p) => <Code>{p.code}</Code>, csv: (p) => p.code },
    { id: 'date', header: 'তারিখ', sortKey: 'date', cell: (p) => date(p.date), csv: (p) => p.date },
    ...(hideSupplier ? [] : [{ id: 'supplier', header: 'Supplier', cell: (p: SupplierPayment) => p.supplier ? <Link to={`/suppliers/${p.supplier.id}`} className="font-medium hover:underline">{p.supplier.name}</Link> : '—', csv: (p: SupplierPayment) => p.supplier?.name }]),
    { id: 'purchase', header: 'কেনার নম্বর', cell: (p) => p.purchase ? <Link to={`/purchases?open=${p.purchase.id}`} className="num text-xs font-medium text-primary hover:underline">{p.purchase.code}</Link> : <Muted>সাধারণ</Muted>, csv: (p) => p.purchase?.code },
    { id: 'method', header: 'মাধ্যম', cell: (p) => p.method ?? <Muted>—</Muted>, csv: (p) => p.method },
    { id: 'amount', header: 'টাকা', align: 'right', fixed: true, cell: (p) => <span className={p.voidedAt ? 'text-muted-foreground line-through' : 'font-semibold'}>{money(p.amount)}</span>, csv: (p) => p.amount },
    { id: 'status', header: '', cell: (p) => p.voidedAt ? <Badge tone="red" title={p.voidReason ?? ''}>বাতিল</Badge> : null },
    { id: 'note', header: 'নোট', defaultHidden: true, cell: (p) => <span className="line-clamp-1 max-w-56 text-muted-foreground">{p.voidedAt ? `বাতিল: ${p.voidReason}` : p.note ?? '—'}</span>, csv: (p) => p.note },
    { id: 'by', header: 'কে দিয়েছে', defaultHidden: true, cell: (p) => <Muted>{p.createdBy ?? '—'}</Muted> },
    {
      id: 'actions', header: '', fixed: true, align: 'right',
      cell: (p) => !p.voidedAt && can('suppliers.pay') ? (
        <Menu>
          <MenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="আরও"><MoreHorizontal /></Button></MenuTrigger>
          <MenuContent>
            <MenuItem danger onSelect={async () => {
              const r = await confirm({ title: `${p.code} বাতিল করবেন?`, description: `${money(p.amount)} আবার supplier-এর বাকিতে যোগ হবে।`, tone: 'danger', confirmText: 'বাতিল করুন', reason: { label: 'কারণ', placeholder: 'যেমন: ভুল করে লেখা হয়েছিল' } });
              if (r) voidPay.mutate({ id: p.id, reason: r.reason });
            }}><Ban />বাতিল করুন</MenuItem>
          </MenuContent>
        </Menu>
      ) : null,
    },
  ];
  return (
    <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={loading} fetching={fetching} error={error}
      getRowId={(p) => p.id} storageKey="supplier-payments" toolbar={toolbar} rowClassName={(p) => (p.voidedAt ? 'opacity-60' : undefined)}
      exportCsv={{ filename: 'supplier-payments.csv', fetchAll: () => fetchAllPages<SupplierPayment>('/supplier-payments', state.params) }} />
  );
}

const schema = z.object({
  supplierId: z.string().min(1, 'Supplier বাছুন'), purchaseId: z.string(), date: z.string().min(1, 'তারিখ দিন'),
  amount: z.string().refine((v) => Number(v) > 0, 'টাকার পরিমাণ দিন'), methodId: z.string(), note: z.string().max(1000),
});

/** Supplier-কে টাকা দেওয়া। purchase দিলে সেই কেনার বিপরীতে। */
export function PaymentDialog({ open, onOpenChange, supplierId, purchase }: {
  open: boolean; onOpenChange: (o: boolean) => void; supplierId?: number; purchase?: { id: number; code: string; due: number };
}) {
  const invalidate = useInvalidate();
  const suppliers = useSupplierOptions(open);
  const methods = useLookups('payment_method');
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { supplierId: '', purchaseId: '', date: today(), amount: '', methodId: '', note: '' } });
  const sid = form.watch('supplierId');
  useEffect(() => {
    if (open) form.reset({ supplierId: supplierId ? String(supplierId) : '', purchaseId: purchase ? String(purchase.id) : '', date: today(), amount: purchase ? String(purchase.due) : '', methodId: methods.options[0]?.value ?? '', note: '' });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const supplier = useQuery({ queryKey: ['/suppliers', Number(sid)], queryFn: () => get<Supplier>(`/suppliers/${sid}`), enabled: open && !!sid });
  const duePurchases = useQuery({
    queryKey: ['/purchases', 'due', sid], enabled: open && !!sid && !purchase,
    queryFn: () => get<Page<Purchase>>('/purchases', { supplierId: sid, status: 'received', pageSize: 100 }),
  });
  const purchaseOpts = (duePurchases.data?.rows ?? []).filter((p) => (p.due ?? 0) > 0).map((p) => ({ value: String(p.id), label: `${p.code} · ${date(p.date)}`, hint: `বাকি ${money(p.due)}` }));

  const submit = form.handleSubmit(async (v) => {
    try {
      const r = await post<{ code: string }>('/supplier-payments', {
        supplierId: Number(v.supplierId), purchaseId: v.purchaseId ? Number(v.purchaseId) : null, date: v.date, amount: Number(v.amount), methodId: v.methodId || null, note: v.note || null,
      });
      await invalidate('/supplier-payments', '/suppliers', '/purchases', '/dashboard');
      toast.success(`${r.code} — ${money(Number(v.amount))} দেওয়া হয়েছে`);
      onOpenChange(false);
    } catch (e) { applyServerError(form, e); }
  });

  const due = supplier.data?.due;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Supplier-কে টাকা দিন" description={purchase ? `কেনা ${purchase.code}-এর বিপরীতে` : undefined}
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>বাতিল</Button><Button onClick={submit} loading={form.formState.isSubmitting}>টাকা দিন</Button></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <ComboField form={form} name="supplierId" label="Supplier" required options={suppliers.options} disabled={!!supplierId} />
        {due != null && (
          <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm">
            <span className="text-muted-foreground">মোট বাকি</span>
            <span className="num font-semibold">{due < 0 ? `অগ্রিম ${money(-due)}` : money(due)}</span>
          </div>
        )}
        {!purchase && sid && <SelectField form={form} name="purchaseId" label="কোন কেনার বিপরীতে" options={purchaseOpts} placeholder="সাধারণ (কোনো নির্দিষ্ট কেনা নয়)" clearable />}
        <div className="grid grid-cols-2 gap-4">
          <MoneyField form={form} name="amount" label="টাকা" required />
          <DateField form={form} name="date" required />
        </div>
        <SelectField form={form} name="methodId" label="মাধ্যম" options={methods.options} clearable placeholder="বাছুন" />
        <TextareaField form={form} name="note" label="নোট" rows={2} placeholder="যেমন: bKash ট্রানজেকশন নম্বর" />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
