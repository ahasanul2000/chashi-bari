import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Ban, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { del, errMsg, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useInvalidate, useLookups } from '@/lib/queries';
import type { Customer } from '@/lib/types';
import { cn, date, money } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Badge, Button } from '@/components/ui/core';
import { Dialog, Menu, MenuContent, MenuItem, MenuTrigger, useConfirm } from '@/components/ui/overlay';
import { DataTable, FilterSelect, TableToolbar, fetchAllPages, useListState, useServerList, type Column } from '@/components/data-table';
import { MoneyField, PhoneField, SelectField, SwitchField, TextField, TextareaField, applyServerError } from '@/components/form';
import { Code, Muted } from '@/components/common';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { CU } from '@/i18n/purchasing';
import { SA } from '@/i18n/sales';

export default function Customers() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const state = useListState({ defaultSort: 'createdAt:desc', filterKeys: ['sourceId', 'customerTypeId', 'blacklisted'] });
  const { data, isLoading, isFetching, error } = useServerList<Customer>('/customers', state);
  const sources = useLookups('order_source');
  const types = useLookups('customer_type');
  const showDue = can('customers.balance');

  const columns: Column<Customer>[] = [
    { id: 'code', header: t(C.code), sortKey: 'code', fixed: true, cell: (c) => <Code>{c.code}</Code>, csv: (c) => c.code },
    { id: 'name', header: t(C.name), sortKey: 'name', fixed: true, cell: (c) => <span className="flex items-center gap-2 font-medium">{c.name}{c.blacklisted && <Badge tone="red"><Ban />{t(SA.blacklisted)}</Badge>}</span>, csv: (c) => c.name },
    { id: 'phone', header: t(C.phone), cell: (c) => c.phone ? <span className="num">{c.phone}</span> : <Muted>—</Muted>, csv: (c) => c.phone },
    { id: 'district', header: t(CU.district), sortKey: 'district', cell: (c) => c.district ?? <Muted>—</Muted>, csv: (c) => c.district },
    { id: 'address', header: t(C.address), defaultHidden: true, cell: (c) => <span className="line-clamp-1 max-w-64 text-muted-foreground">{c.address ?? '—'}</span>, csv: (c) => c.address },
    { id: 'source', header: t(CU.source), cell: (c) => c.source?.label ?? <Muted>—</Muted>, csv: (c) => c.source?.label },
    { id: 'type', header: t(CU.type), cell: (c) => c.customerType ? <Badge tone="outline">{c.customerType.label}</Badge> : <Muted>—</Muted>, csv: (c) => c.customerType?.label },
    { id: 'orders', header: t(CU.orders), align: 'right', cell: (c) => <span className="num">{c.stats?.orders ?? 0}</span>, csv: (c) => c.stats?.orders },
    { id: 'delivered', header: t(CU.delivered), align: 'right', defaultHidden: true, cell: (c) => <span className="num">{c.stats?.delivered ?? 0}</span>, csv: (c) => c.stats?.delivered },
    {
      id: 'returned', header: t(CU.returned), align: 'right', csv: (c) => c.stats?.returned,
      cell: (c) => c.stats?.risky
        ? <Badge tone="amber" title={t(SA.riskHint(c.stats.returned))}><AlertTriangle />{c.stats.returned}</Badge>
        : <span className={cn('num', !c.stats?.returned && 'text-muted-foreground')}>{c.stats?.returned ?? 0}</span>,
    },
    { id: 'spent', header: t(CU.spent), align: 'right', cell: (c) => <span className="num">{money(c.stats?.spent ?? 0)}</span>, csv: (c) => c.stats?.spent },
    { id: 'lastOrder', header: t(CU.lastOrder), cell: (c) => c.stats?.lastOrder ? <span className="whitespace-nowrap">{date(c.stats.lastOrder)}</span> : <Muted>—</Muted>, csv: (c) => c.stats?.lastOrder },
    ...(showDue ? [{
      id: 'due', header: t(SA.due), align: 'right' as const, csv: (c: Customer) => c.stats?.due,
      cell: (c: Customer) => {
        const d = c.stats?.due ?? 0;
        return d > 0 ? <span className="num font-medium text-destructive">{money(d)}</span> : d < 0 ? <span className="num text-emerald-600 dark:text-emerald-400" title={t(CU.creditTip)}>+{money(-d)}</span> : <Muted>—</Muted>;
      },
    }] : []),
    { id: 'createdAt', header: t(CU.added), sortKey: 'createdAt', defaultHidden: true, cell: (c) => <Muted>{date(c.createdAt)}</Muted>, csv: (c) => c.createdAt.slice(0, 10) },
    ...(can('customers.edit') ? [{
      id: 'actions', header: '', fixed: true, align: 'right' as const,
      cell: (c: Customer) => (
        <Menu>
          <MenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={t(C.more)} onClick={(e) => e.stopPropagation()}><MoreHorizontal /></Button></MenuTrigger>
          <MenuContent onClick={(e) => e.stopPropagation()}><MenuItem onSelect={() => setEditing(c)}><Pencil />{t(C.edit)}</MenuItem></MenuContent>
        </Menu>
      ),
    }] : []),
  ];

  return (
    <>
      <PageHeader title={t(CU.title)} description={t(CU.subtitle)}
        actions={<Can perm="customers.create"><Button onClick={() => setEditing('new')}><Plus />{t(CU.newCustomer)}</Button></Can>} />
      <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(c) => c.id} onRowClick={(c) => nav(`/customers/${c.id}`)} storageKey="customers"
        exportCsv={can('customers.contact') ? { filename: 'customers.csv', fetchAll: () => fetchAllPages<Customer>('/customers', state.params) } : undefined}
        toolbar={<TableToolbar state={state} searchPlaceholder={t(CU.searchPh)} filters={<>
          <FilterSelect state={state} name="sourceId" placeholder={t(CU.allSources)} options={sources.options} />
          <FilterSelect state={state} name="customerTypeId" placeholder={t(CU.allTypes)} options={types.options} />
          <FilterSelect state={state} name="blacklisted" placeholder={t(CU.everyone)} options={[{ value: 'true', label: t(CU.onlyBlacklist) }, { value: 'false', label: t(CU.exceptBlacklist) }]} />
        </>} />} />
      <CustomerDialog value={editing} onClose={() => setEditing(null)} />
    </>
  );
}

const schema = z.object({
  name: z.string().trim().min(1, zm(CU.nameRequired)).max(120),
  phone: z.string().refine((v) => v === '' || v.includes('•') || /^(\+?88)?01[3-9]\d{8}$/.test(v), zm(CU.phoneInvalid)),
  district: z.string().max(60), address: z.string().max(1000), sourceId: z.string(), customerTypeId: z.string(),
  blacklisted: z.boolean(), notes: z.string().max(2000),
  creditLimit: z.string().refine((v) => v === '' || (!isNaN(Number(v)) && Number(v) >= 0), zm(CU.creditLimitInvalid)),
});

/** নতুন customer বা সম্পাদনা — Customer-এর বিস্তারিত পাতাও এটা ব্যবহার করে */
export function CustomerDialog({ value, onClose, onSaved, onDeleted }: { value: Customer | 'new' | null; onClose: () => void; onSaved?: (c: Customer) => void; onDeleted?: () => void }) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const invalidate = useInvalidate();
  const sources = useLookups('order_source');
  const types = useLookups('customer_type');
  const c = value && value !== 'new' ? value : null;
  const contact = can('customers.contact');
  const canLimit = can('sales.credit_override');
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: '', phone: '', district: '', address: '', sourceId: '', customerTypeId: '', blacklisted: false, notes: '', creditLimit: '' } });
  useEffect(() => {
    if (value) form.reset({ name: c?.name ?? '', phone: c?.phone ?? '', district: c?.district ?? '', address: c?.address ?? '', sourceId: c?.source ? String(c.source.id) : '', customerTypeId: c?.customerType ? String(c.customerType.id) : '', blacklisted: c?.blacklisted ?? false, notes: c?.notes ?? '', creditLimit: c?.creditLimit != null ? String(c.creditLimit) : '' });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = form.handleSubmit(async (v) => {
    const body: Record<string, unknown> = { ...v, sourceId: v.sourceId || null, customerTypeId: v.customerTypeId || null, creditLimit: v.creditLimit === '' ? null : Number(v.creditLimit) };
    // বাকির সীমা শুধু credit_override থাকলে পাঠানো হয় (server-ও তাই মানে)
    if (!canLimit) delete body.creditLimit;
    // ফোন/ঠিকানা দেখার অনুমতি না থাকলে লুকানো মান ফেরত পাঠানো যাবে না
    if (c && !contact) { delete body.phone; delete body.address; }
    try {
      const saved = c ? await put<Customer>(`/customers/${c.id}`, body) : await post<Customer>('/customers', body);
      await invalidate('/customers', '/dashboard');
      toast.success(t(c ? CU.updated : CU.addedToast));
      onSaved?.(saved);
      onClose();
    } catch (e) { applyServerError(form, e); }
  });
  const remove = async () => {
    if (!c || !(await confirm({ title: t(CU.deleteTitle(c.name)), tone: 'danger', confirmText: t(C.delete) }))) return;
    try { await del(`/customers/${c.id}`); await invalidate('/customers'); toast.success(t(CU.deleted)); onClose(); onDeleted?.(); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()} title={c ? `${c.name}` : t(CU.newCustomer)} description={c ? c.code : undefined} size="lg"
      footer={<>
        {c && can('customers.delete') && <Button variant="ghost" className="mr-auto text-destructive" onClick={remove}><Trash2 />{t(C.delete)}</Button>}
        <Button variant="outline" onClick={onClose}>{t(C.cancel)}</Button><Button onClick={submit} loading={form.formState.isSubmitting}>{t(C.save)}</Button>
      </>}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <TextField form={form} name="name" label={t(C.name)} required autoFocus />
        <PhoneField form={form} name="phone" disabled={!!c && !contact} hint={c && !contact ? t(CU.noPhonePerm) : undefined} />
        <TextField form={form} name="district" label={t(CU.district)} />
        <SelectField form={form} name="customerTypeId" label={t(CU.type)} options={types.options} clearable placeholder={t(C.select)} />
        <TextareaField form={form} name="address" label={t(C.address)} rows={2} className="sm:col-span-2" disabled={!!c && !contact} />
        <SelectField form={form} name="sourceId" label={t(CU.cameFrom)} options={sources.options} clearable placeholder={t(C.select)} />
        <TextareaField form={form} name="notes" label={t(C.notes)} rows={1} />
        {canLimit && <MoneyField form={form} name="creditLimit" label={t(CU.creditLimit)} placeholder={t(CU.noLimit)} hint={t(CU.creditLimitHint)} className="sm:col-span-2" />}
        <SwitchField form={form} name="blacklisted" label={t(SA.blacklisted)} hint={t(CU.blacklistHint)} className="sm:col-span-2" />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
