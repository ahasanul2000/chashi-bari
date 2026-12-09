import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Ban, ListPlus, MoreHorizontal, Plus, Receipt } from 'lucide-react';
import { post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAccounts, useAction, useInvalidate, useLookups } from '@/lib/queries';
import type { Expense } from '@/lib/types';
import { cn, date, dateTime, money, today } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Badge, Button, Card } from '@/components/ui/core';
import { Dialog, Menu, MenuContent, MenuItem, MenuTrigger, Sheet, useConfirm } from '@/components/ui/overlay';
import { DataTable, EmptyState, FilterSelect, TableToolbar, fetchAllPages, useListState, useServerList, type Column } from '@/components/data-table';
import { ComboField, DateField, MoneyField, SelectField, TextField, TextareaField, applyServerError } from '@/components/form';
import { Code, InfoList, Muted } from '@/components/common';
import { DateRange } from '../stock/Stock';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { F } from '@/i18n/finance';
import type { Page } from '@/lib/api';

const INVALIDATE = ['/expenses', '/accounts', '/dashboard', '/reports'];

export default function Expenses() {
  const [sp, setSp] = useSearchParams();
  const openId = Number(sp.get('open')) || null;
  const { can } = useAuth();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(sp.get('new') === '1');
  const state = useListState({ defaultSort: 'date:desc', filterKeys: ['typeId', 'accountId', 'from', 'to', 'status'] });
  const { data, isLoading, isFetching, error } = useServerList<Expense>('/expenses', state) as { data?: Page<Expense> & { sum: number }; isLoading: boolean; isFetching: boolean; error: unknown };
  const types = useLookups('expense_type', { includeInactive: true });
  const acc = useAccounts({ includeInactive: true });
  const setOpen = (id: number | null) => setSp((p) => { const n = new URLSearchParams(p); if (id) n.set('open', String(id)); else n.delete('open'); n.delete('new'); return n; }, { replace: true });
  const voidEx = useAction(({ id, reason }: { id: number; reason: string }) => post(`/expenses/${id}/void`, { reason }), { invalidate: INVALIDATE, success: t(F.voidedToast) });
  const askVoid = async (x: Expense) => {
    const r = await confirm({ title: t(F.voidExpenseTitle(x.code)), description: t(F.voidExpenseDesc(money(x.amount))), tone: 'danger', confirmText: t(F.voidAction), reason: { label: t(C.reason), placeholder: t(F.voidExpenseReasonPh) } });
    if (r) voidEx.mutate({ id: x.id, reason: r.reason });
  };
  useEffect(() => { if (sp.get('new')) setSp((p) => { const n = new URLSearchParams(p); n.delete('new'); return n; }, { replace: true }); }, [sp, setSp]);
  const open = data?.rows.find((x) => x.id === openId) ?? null;

  const columns: Column<Expense>[] = [
    { id: 'code', header: t(C.number), sortKey: 'code', fixed: true, cell: (x) => <Code>{x.code}</Code>, csv: (x) => x.code },
    { id: 'date', header: t(C.date), sortKey: 'date', cell: (x) => <span className="whitespace-nowrap">{date(x.date)}</span>, csv: (x) => x.date },
    { id: 'type', header: t(F.expenseType), cell: (x) => <span className="font-medium">{x.type.label}</span>, csv: (x) => x.type.label },
    { id: 'payee', header: t(F.payee), cell: (x) => x.payee ?? <Muted>—</Muted>, csv: (x) => x.payee },
    { id: 'account', header: t(F.paidFrom), cell: (x) => x.account.name, csv: (x) => x.account.name },
    { id: 'amount', header: t(C.amount), sortKey: 'amount', align: 'right', fixed: true, cell: (x) => <span className={x.voidedAt ? 'text-muted-foreground line-through' : 'font-semibold'}>{money(x.amount)}</span>, csv: (x) => x.amount },
    { id: 'note', header: t(C.note), cell: (x) => <span className="line-clamp-1 max-w-56 text-muted-foreground">{x.voidedAt ? t(F.voidedX(x.voidReason ?? '')) : x.note ?? '—'}</span>, csv: (x) => x.note },
    { id: 'by', header: t(F.enteredBy), defaultHidden: true, cell: (x) => <Muted>{x.createdBy ?? '—'}</Muted>, csv: (x) => x.createdBy },
    { id: 'status', header: '', cell: (x) => (x.voidedAt ? <Badge tone="red" title={x.voidReason ?? ''}>{t(F.voided)}</Badge> : null), csv: (x) => (x.voidedAt ? 'void' : '') },
    {
      id: 'actions', header: '', fixed: true, align: 'right',
      cell: (x) => !x.voidedAt && can('expenses.void') ? (
        <span onClick={(e) => e.stopPropagation()}>
          <Menu>
            <MenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={t(C.more)}><MoreHorizontal /></Button></MenuTrigger>
            <MenuContent><MenuItem danger onSelect={() => askVoid(x)}><Ban />{t(F.voidAction)}</MenuItem></MenuContent>
          </Menu>
        </span>
      ) : null,
    },
  ];

  return (
    <>
      <PageHeader title={t(F.expensesTitle)} description={t(F.expensesSubtitle)}
        actions={<Can perm="expenses.create"><Button onClick={() => setAdding(true)}><Plus />{t(F.addExpense)}</Button></Can>} />

      <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-lg bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300"><Receipt className="size-5" /></span>
          <div>
            <p className="text-[13px] font-medium text-muted-foreground">{t(F.totalForFilter)}</p>
            <p className="text-xl font-semibold tracking-tight">{data ? money(data.sum) : '—'}</p>
          </div>
        </div>
        <Muted>{t(F.excludingVoid)}{data ? ` · ${t(C.ofTotal(data.rows.length ? (data.page - 1) * data.pageSize + 1 : 0, (data.page - 1) * data.pageSize + data.rows.length, String(data.total)))}` : ''}</Muted>
      </Card>

      <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(x) => x.id} storageKey="expenses" onRowClick={(x) => setOpen(x.id)}
        rowClassName={(x) => cn(x.voidedAt && 'opacity-60', x.id === openId && 'bg-primary/5 ring-1 ring-inset ring-primary/30')}
        exportCsv={{ filename: 'expenses.csv', fetchAll: () => fetchAllPages<Expense>('/expenses', state.params) }}
        empty={state.activeFilters || state.q ? undefined : <EmptyState icon={<Receipt className="size-5" />} title={t(F.noExpenses)}
          action={can('expenses.create') && <Button size="sm" onClick={() => setAdding(true)}><Plus />{t(F.addExpense)}</Button>} />}
        toolbar={<TableToolbar state={state} searchPlaceholder={t(F.expenseSearchPh)} filters={<>
          <FilterSelect state={state} name="typeId" placeholder={t(F.allTypes)} options={types.options} />
          <FilterSelect state={state} name="accountId" placeholder={t(F.allAccounts)} options={acc.options} />
          <FilterSelect state={state} name="status" placeholder={t(C.allStatus)} className="min-w-28" options={[{ value: 'active', label: t(F.statusActive) }, { value: 'void', label: t(F.statusVoid) }]} />
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
        </>} />} />

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)} title={open ? t(F.expenseX(open.code)) : ''}
        description={open && <span className="flex items-center gap-2">{open.type.label}{open.voidedAt && <Badge tone="red">{t(F.voided)}</Badge>}</span>}
        footer={open && !open.voidedAt && can('expenses.void') ? <Button variant="outline" className="text-destructive" onClick={() => askVoid(open)} loading={voidEx.isPending}><Ban />{t(F.voidAction)}</Button> : undefined}>
        {open && (
          <div className="space-y-5">
            <p className={cn('text-3xl font-semibold tracking-tight', open.voidedAt && 'text-muted-foreground line-through')}>{money(open.amount)}</p>
            {open.voidedAt && <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">{t(F.voidedX(open.voidReason ?? ''))}</div>}
            <InfoList items={[
              { label: t(C.date), value: date(open.date) }, { label: t(F.expenseType), value: open.type.label },
              { label: t(F.paidFrom), value: can('accounts.view') ? <Link to={`/accounts/${open.account.id}`} className="text-primary hover:underline">{open.account.name}</Link> : open.account.name },
              { label: t(F.payee), value: open.payee },
              { label: t(F.enteredBy), value: <>{open.createdBy ?? '—'} <Muted>{dateTime(open.createdAt)}</Muted></> },
              ...(open.note ? [{ label: t(C.note), value: open.note, full: true }] : []),
            ]} />
          </div>
        )}
      </Sheet>

      <ExpenseDialog open={adding} onOpenChange={setAdding} />
    </>
  );
}

const schema = z.object({
  date: z.string().min(1), typeId: z.string().min(1, zm(F.typeRequired)), accountId: z.string().min(1, zm(F.chooseAccount)),
  amount: z.string().refine((v) => Number(v) > 0, zm(F.amountRequired)), payee: z.string().max(120), note: z.string().max(1000),
});

export function ExpenseDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const types = useLookups('expense_type');
  const acc = useAccounts();
  const invalidate = useInvalidate();
  const again = useRef(false);
  const [count, setCount] = useState(0);
  const cashId = acc.list.find((a) => a.type === 'cash' && a.isDefault)?.id ?? acc.list.find((a) => a.type === 'cash')?.id;
  const defAcc = cashId ? String(cashId) : acc.defaultId;
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { date: today(), typeId: '', accountId: '', amount: '', payee: '', note: '' } });
  useEffect(() => { if (open) { setCount(0); form.reset({ date: today(), typeId: '', accountId: defAcc, amount: '', payee: '', note: '' }); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = form.handleSubmit(async (v) => {
    try {
      const r = await post<{ code: string }>('/expenses', { date: v.date, typeId: Number(v.typeId), accountId: Number(v.accountId), amount: Number(v.amount), payee: v.payee || null, note: v.note || null });
      await invalidate(...INVALIDATE);
      toast.success(t(F.expenseSaved(r.code, money(Number(v.amount)))));
      if (again.current) {
        // তারিখ ও account থাকুক — পরপর কয়েকটা লেখা সহজ
        form.reset({ date: v.date, typeId: '', accountId: v.accountId, amount: '', payee: '', note: '' });
        setCount((c) => c + 1);
        setTimeout(() => document.getElementById('expense-type')?.querySelector('button')?.focus(), 50);
      } else onOpenChange(false);
    } catch (e) { applyServerError(form, e); }
  });
  const go = (another: boolean) => { again.current = another; submit(); };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(F.addExpense)} description={count ? t(F.savedCountX(count)) : undefined}
      footer={<>
        <Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button>
        <Button variant="secondary" onClick={() => go(true)} loading={form.formState.isSubmitting && again.current}><ListPlus />{t(F.saveAndAdd)}</Button>
        <Button onClick={() => go(false)} loading={form.formState.isSubmitting && !again.current}>{t(C.save)}</Button>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); go(false); }} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <div id="expense-type"><ComboField form={form} name="typeId" label={t(F.expenseType)} required options={types.options}
            footer={<Link to="/settings?tab=lists&type=expense_type" className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-primary hover:bg-accent"><Plus className="size-4" />{t(F.manageTypes)}</Link>} /></div>
          <MoneyField form={form} name="amount" label={t(C.amount)} required />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField form={form} name="accountId" label={t(F.paidFrom)} required options={acc.options} />
          <DateField form={form} name="date" required />
        </div>
        <TextField form={form} name="payee" label={t(F.payee)} placeholder={t(F.payeePh)} />
        <TextareaField form={form} name="note" label={t(C.note)} rows={2} placeholder={t(F.expenseNotePh)} />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
