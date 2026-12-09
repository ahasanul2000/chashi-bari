import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useInvalidate } from '@/lib/queries';
import type { Supplier } from '@/lib/types';
import { date, money } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Badge, Button } from '@/components/ui/core';
import { Dialog } from '@/components/ui/overlay';
import { DataTable, FilterSelect, TableToolbar, fetchAllPages, useListState, useServerList, type Column } from '@/components/data-table';
import { MoneyField, PhoneField, SwitchField, TextField, TextareaField, applyServerError } from '@/components/form';
import { Code, Muted } from '@/components/common';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { SU } from '@/i18n/purchasing';

export default function Suppliers() {
  const nav = useNavigate();
  const { can } = useAuth();
  const showBal = can('suppliers.balance');
  const [creating, setCreating] = useState(false);
  const state = useListState({ defaultSort: 'code:asc', filterKeys: ['active'] });
  const { data, isLoading, isFetching, error } = useServerList<Supplier>('/suppliers', state);

  const columns: Column<Supplier>[] = [
    { id: 'code', header: t(C.code), sortKey: 'code', fixed: true, cell: (s) => <Code>{s.code}</Code>, csv: (s) => s.code },
    { id: 'name', header: t(C.name), sortKey: 'name', fixed: true, cell: (s) => <div><div className="font-medium">{s.name}</div>{s.company && <Muted>{s.company}</Muted>}</div>, csv: (s) => s.name },
    { id: 'phone', header: t(C.phone), cell: (s) => s.phone ? <a href={`tel:${s.phone}`} onClick={(e) => e.stopPropagation()} className="num hover:underline">{s.phone}</a> : <Muted>—</Muted>, csv: (s) => s.phone },
    { id: 'items', header: t(SU.supplies), cell: (s) => <span className="line-clamp-1 max-w-56 text-muted-foreground">{s.items ?? '—'}</span>, csv: (s) => s.items },
    ...(showBal ? [
      { id: 'purchased', header: t(SU.totalPurchased), align: 'right' as const, defaultHidden: true, cell: (s: Supplier) => money(s.totalPurchased), csv: (s: Supplier) => s.totalPurchased },
      { id: 'paid', header: t(SU.totalPaid), align: 'right' as const, defaultHidden: true, cell: (s: Supplier) => money(s.totalPaid), csv: (s: Supplier) => s.totalPaid },
      {
        id: 'due', header: t(SU.due), sortKey: 'due', align: 'right' as const, csv: (s: Supplier) => s.due,
        cell: (s: Supplier) => (s.due ?? 0) > 0 ? <span className="font-semibold text-destructive">{money(s.due)}</span> : (s.due ?? 0) < 0 ? <Badge tone="blue">{t(SU.advanceX(money(-(s.due ?? 0))))}</Badge> : <Muted>{t(SU.zero)}</Muted>,
      },
      { id: 'last', header: t(SU.lastPurchase), align: 'right' as const, cell: (s: Supplier) => <Muted>{date(s.lastPurchase)}</Muted> },
    ] : []),
    { id: 'active', header: t(C.status), cell: (s) => (s.active ? <Badge tone="green">{t(C.active)}</Badge> : <Badge>{t(C.inactive)}</Badge>) },
  ];

  return (
    <>
      <PageHeader title={t(SU.title)} description={t(SU.subtitle)}
        actions={<Can perm="suppliers.create"><Button onClick={() => setCreating(true)}><Plus />{t(SU.newSupplier)}</Button></Can>} />
      <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(s) => s.id} onRowClick={(s) => nav(`/suppliers/${s.id}`)} storageKey="suppliers"
        rowClassName={(s) => (s.active ? undefined : 'opacity-60')}
        exportCsv={{ filename: 'suppliers.csv', fetchAll: () => fetchAllPages<Supplier>('/suppliers', state.params) }}
        toolbar={<TableToolbar state={state} searchPlaceholder={t(SU.searchPh)} filters={
          <FilterSelect state={state} name="active" placeholder={t(C.activeAndInactive)} options={[{ value: 'true', label: t(C.onlyActive) }, { value: 'false', label: t(C.onlyInactive) }]} />
        } />} />
      <SupplierDialog open={creating} onOpenChange={setCreating} onSaved={(s) => nav(`/suppliers/${s.id}`)} />
    </>
  );
}

const schema = z.object({
  name: z.string().trim().min(1, zm(SU.nameRequired)).max(120),
  company: z.string().max(120), phone: z.string().refine((v) => v === '' || /^(\+?88)?01[3-9]\d{8}$/.test(v), zm(SU.phoneInvalid)),
  address: z.string().max(500), items: z.string().max(500),
  openingDue: z.string().refine((v) => v === '' || (!isNaN(Number(v)) && Number(v) >= 0), zm(SU.validMoney)),
  active: z.boolean(), notes: z.string().max(2000),
});

export function SupplierDialog({ open, onOpenChange, supplier, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; supplier?: Supplier; onSaved?: (s: Supplier) => void }) {
  const { can } = useAuth();
  const invalidate = useInvalidate();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: '', company: '', phone: '', address: '', items: '', openingDue: '', active: true, notes: '' } });
  useEffect(() => {
    if (!open) return;
    const s = supplier;
    form.reset({ name: s?.name ?? '', company: s?.company ?? '', phone: s?.phone ?? '', address: s?.address ?? '', items: s?.items ?? '', openingDue: s?.openingDue ? String(s.openingDue) : '', active: s?.active ?? true, notes: s?.notes ?? '' });
  }, [open, supplier, form]);

  const submit = form.handleSubmit(async (v) => {
    const body: Record<string, unknown> = { ...v, openingDue: v.openingDue === '' ? 0 : Number(v.openingDue) };
    if (!can('suppliers.balance')) delete body.openingDue;
    try {
      const s = supplier ? await put<Supplier>(`/suppliers/${supplier.id}`, body) : await post<Supplier>('/suppliers', body);
      await invalidate('/suppliers', '/dashboard');
      toast.success(supplier ? t(SU.updated) : t(SU.addedX(s.code)));
      onOpenChange(false); onSaved?.(s);
    } catch (e) { applyServerError(form, e); }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={supplier ? t(SU.editTitle) : t(SU.newSupplier)} size="lg"
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button><Button onClick={submit} loading={form.formState.isSubmitting}>{t(C.save)}</Button></>}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <TextField form={form} name="name" label={t(C.name)} required autoFocus />
        <TextField form={form} name="company" label={t(SU.company)} placeholder={t(C.optional)} />
        <PhoneField form={form} name="phone" />
        <TextField form={form} name="items" label={t(SU.suppliesLabel)} placeholder={t(SU.suppliesPh)} />
        <TextareaField form={form} name="address" label={t(C.address)} rows={2} className="sm:col-span-2" />
        {can('suppliers.balance') && <MoneyField form={form} name="openingDue" label={t(SU.openingDue)} hint={t(SU.openingDueHint)} />}
        <TextareaField form={form} name="notes" label={t(C.notes)} rows={2} className={can('suppliers.balance') ? '' : 'sm:col-span-2'} />
        {supplier && <SwitchField form={form} name="active" label={t(C.isActive)} hint={t(SU.activeHint)} className="sm:col-span-2" />}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
