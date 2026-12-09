import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Ban, Plus, Trash2 } from 'lucide-react';
import { del, errMsg, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useInvalidate, useLookups } from '@/lib/queries';
import type { Customer } from '@/lib/types';
import { date } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Badge, Button } from '@/components/ui/core';
import { Dialog, useConfirm } from '@/components/ui/overlay';
import { DataTable, FilterSelect, TableToolbar, fetchAllPages, useListState, useServerList, type Column } from '@/components/data-table';
import { PhoneField, SelectField, SwitchField, TextField, TextareaField, applyServerError } from '@/components/form';
import { Code, Muted } from '@/components/common';

export default function Customers() {
  const { can } = useAuth();
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const state = useListState({ defaultSort: 'createdAt:desc', filterKeys: ['sourceId', 'customerTypeId', 'blacklisted'] });
  const { data, isLoading, isFetching, error } = useServerList<Customer>('/customers', state);
  const sources = useLookups('order_source');
  const types = useLookups('customer_type');

  const columns: Column<Customer>[] = [
    { id: 'code', header: 'কোড', sortKey: 'code', fixed: true, cell: (c) => <Code>{c.code}</Code>, csv: (c) => c.code },
    { id: 'name', header: 'নাম', sortKey: 'name', fixed: true, cell: (c) => <span className="flex items-center gap-2 font-medium">{c.name}{c.blacklisted && <Badge tone="red"><Ban />Blacklist</Badge>}</span>, csv: (c) => c.name },
    { id: 'phone', header: 'ফোন', cell: (c) => c.phone ? <span className="num">{c.phone}</span> : <Muted>—</Muted>, csv: (c) => c.phone },
    { id: 'district', header: 'জেলা', sortKey: 'district', cell: (c) => c.district ?? <Muted>—</Muted>, csv: (c) => c.district },
    { id: 'address', header: 'ঠিকানা', defaultHidden: true, cell: (c) => <span className="line-clamp-1 max-w-64 text-muted-foreground">{c.address ?? '—'}</span>, csv: (c) => c.address },
    { id: 'source', header: 'কোথা থেকে', cell: (c) => c.source?.label ?? <Muted>—</Muted>, csv: (c) => c.source?.label },
    { id: 'type', header: 'ধরন', cell: (c) => c.customerType ? <Badge tone="outline">{c.customerType.label}</Badge> : <Muted>—</Muted>, csv: (c) => c.customerType?.label },
    { id: 'createdAt', header: 'যোগ হয়েছে', sortKey: 'createdAt', cell: (c) => <Muted>{date(c.createdAt)}</Muted>, csv: (c) => c.createdAt.slice(0, 10) },
  ];

  return (
    <>
      <PageHeader title="Customer" description="ক্রেতাদের তালিকা — order লেখার সময় ফোন নম্বর দিলেই খুঁজে পাবে"
        actions={<Can perm="customers.create"><Button onClick={() => setEditing('new')}><Plus />নতুন customer</Button></Can>} />
      <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(c) => c.id} onRowClick={can('customers.edit') ? (c) => setEditing(c) : undefined} storageKey="customers"
        exportCsv={can('customers.contact') ? { filename: 'customers.csv', fetchAll: () => fetchAllPages<Customer>('/customers', state.params) } : undefined}
        toolbar={<TableToolbar state={state} searchPlaceholder="নাম, ফোন বা কোড…" filters={<>
          <FilterSelect state={state} name="sourceId" placeholder="সব উৎস" options={sources.options} />
          <FilterSelect state={state} name="customerTypeId" placeholder="সব ধরন" options={types.options} />
          <FilterSelect state={state} name="blacklisted" placeholder="সবাই" options={[{ value: 'true', label: 'শুধু blacklist' }, { value: 'false', label: 'blacklist বাদে' }]} />
        </>} />} />
      <CustomerDialog value={editing} onClose={() => setEditing(null)} />
    </>
  );
}

const schema = z.object({
  name: z.string().trim().min(1, 'নাম দিন').max(120),
  phone: z.string().refine((v) => v === '' || v.includes('•') || /^(\+?88)?01[3-9]\d{8}$/.test(v), 'ফোন নম্বর ঠিক নেই (01XXXXXXXXX)'),
  district: z.string().max(60), address: z.string().max(1000), sourceId: z.string(), customerTypeId: z.string(),
  blacklisted: z.boolean(), notes: z.string().max(2000),
});

function CustomerDialog({ value, onClose }: { value: Customer | 'new' | null; onClose: () => void }) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const invalidate = useInvalidate();
  const sources = useLookups('order_source');
  const types = useLookups('customer_type');
  const c = value && value !== 'new' ? value : null;
  const contact = can('customers.contact');
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: '', phone: '', district: '', address: '', sourceId: '', customerTypeId: '', blacklisted: false, notes: '' } });
  useEffect(() => {
    if (value) form.reset({ name: c?.name ?? '', phone: c?.phone ?? '', district: c?.district ?? '', address: c?.address ?? '', sourceId: c?.source ? String(c.source.id) : '', customerTypeId: c?.customerType ? String(c.customerType.id) : '', blacklisted: c?.blacklisted ?? false, notes: c?.notes ?? '' });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = form.handleSubmit(async (v) => {
    const body: Record<string, unknown> = { ...v, sourceId: v.sourceId || null, customerTypeId: v.customerTypeId || null };
    // ফোন/ঠিকানা দেখার অনুমতি না থাকলে লুকানো মান ফেরত পাঠানো যাবে না
    if (c && !contact) { delete body.phone; delete body.address; }
    try {
      if (c) await put(`/customers/${c.id}`, body); else await post('/customers', body);
      await invalidate('/customers', '/dashboard');
      toast.success(c ? 'হালনাগাদ হয়েছে' : 'Customer যোগ হয়েছে');
      onClose();
    } catch (e) { applyServerError(form, e); }
  });
  const remove = async () => {
    if (!c || !(await confirm({ title: `${c.name} মুছবেন?`, tone: 'danger', confirmText: 'মুছুন' }))) return;
    try { await del(`/customers/${c.id}`); await invalidate('/customers'); toast.success('মুছে ফেলা হয়েছে'); onClose(); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()} title={c ? `${c.name}` : 'নতুন customer'} description={c ? c.code : undefined} size="lg"
      footer={<>
        {c && can('customers.delete') && <Button variant="ghost" className="mr-auto text-destructive" onClick={remove}><Trash2 />মুছুন</Button>}
        <Button variant="outline" onClick={onClose}>বাতিল</Button><Button onClick={submit} loading={form.formState.isSubmitting}>সংরক্ষণ</Button>
      </>}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <TextField form={form} name="name" label="নাম" required autoFocus />
        <PhoneField form={form} name="phone" disabled={!!c && !contact} hint={c && !contact ? 'ফোন দেখার অনুমতি নেই' : undefined} />
        <TextField form={form} name="district" label="জেলা" />
        <SelectField form={form} name="customerTypeId" label="ধরন" options={types.options} clearable placeholder="বাছুন" />
        <TextareaField form={form} name="address" label="ঠিকানা" rows={2} className="sm:col-span-2" disabled={!!c && !contact} />
        <SelectField form={form} name="sourceId" label="কোথা থেকে এসেছে" options={sources.options} clearable placeholder="বাছুন" />
        <TextareaField form={form} name="notes" label="নোট" rows={1} />
        <SwitchField form={form} name="blacklisted" label="Blacklist" hint="ভুয়া order, বারবার ফেরত — এমন ক্রেতা চিহ্নিত রাখুন" className="sm:col-span-2" />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
