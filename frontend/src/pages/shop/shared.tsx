import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { AlertTriangle, Ban, FileText, HandCoins, MoreHorizontal, Printer, Undo2, X } from 'lucide-react';
import { errMsg, get, post, type Page } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAccounts, useAction, useInvalidate } from '@/lib/queries';
import type { Customer, CustomerPaymentRow, Order } from '@/lib/types';
import { cn, date, dateTime, money, qty, today } from '@/lib/utils';
import { Badge, Button, Skeleton } from '@/components/ui/core';
import { AsyncSearch } from '@/components/ui/combobox';
import { Dialog, Menu, MenuContent, MenuItem, MenuTrigger, Select, Sheet, useConfirm } from '@/components/ui/overlay';
import { DataTable, type Column, type ListState, fetchAllPages } from '@/components/data-table';
import { DateField, Field, MoneyField, NumberInput, SelectField, TextareaField, applyServerError } from '@/components/form';
import { Code, InfoList, Muted, Totals } from '@/components/common';
import { ChannelBadge, OrderStatusBadge } from '@/components/sales';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { SA } from '@/i18n/sales';
import { SH } from '@/i18n/shop';

export const r2 = (n: number) => Math.round(n * 100) / 100;
/** যেসব query টাকা/বাকির সাথে জড়িত — বিক্রি বা টাকা নেওয়ার পর আবার আনতে হয় */
export const MONEY_KEYS = ['/orders', '/customers', '/customer-payments', '/dashboard', '/accounts', '/stock', '/products'];

/** ছাপার পাতা নতুন tab-এ (নিজে থেকে print dialog খোলে) */
export function openPrint(id: number, kind: 'receipt' | 'invoice') {
  const url = kind === 'receipt' ? `/print/order/${id}?paper=thermal80&auto=1` : `/print/order/${id}?paper=a5&type=invoice&auto=1`;
  window.open(url, '_blank');
}

/* ───────── Customer খোঁজা ───────── */
export function CustomerSearch({ onPick, placeholder, autoFocus, invalid, className }: {
  onPick: (c: Customer) => void; placeholder?: string; autoFocus?: boolean; invalid?: boolean; className?: string;
}) {
  const search = useCallback((q: string) => get<Page<Customer>>('/customers', { q, pageSize: 10, sort: 'name:asc' }).then((r) => r.rows), []);
  return (
    <AsyncSearch<Customer> search={search} onPick={onPick} getKey={(c) => c.id} placeholder={placeholder ?? t(SH.customerSearchPh)} autoFocus={autoFocus} invalid={invalid} className={className}
      renderItem={(c) => (
        <div className="flex w-full items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 truncate font-medium">{c.name}{c.blacklisted && <Badge tone="red">{t(SA.blacklisted)}</Badge>}{c.stats?.risky && <Badge tone="amber">{t(SA.risky)}</Badge>}</div>
            <div className="num text-xs text-muted-foreground">{c.phone ?? '—'} · {c.code}</div>
          </div>
          {(c.stats?.due ?? 0) > 0 && <span className="num shrink-0 text-xs text-destructive">{t(SH.dueX(money(c.stats!.due)))}</span>}
        </div>
      )} />
  );
}

/** বাছাই করা customer-এর ছোট কার্ড: বাকি, সীমা, ঝুঁকি */
export function CustomerCard({ c, onClear, extra, className }: { c: Customer; onClear?: () => void; extra?: ReactNode; className?: string }) {
  const due = c.stats?.due;
  const limit = c.creditLimit;
  return (
    <div className={cn('rounded-lg border bg-muted/30 p-3', className)}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link to={`/customers/${c.id}`} target="_blank" className="truncate font-medium hover:underline">{c.name}</Link>
            <Code>{c.code}</Code>
            {c.blacklisted && <Badge tone="red"><Ban />{t(SA.blacklisted)}</Badge>}
            {c.stats?.risky && <Badge tone="amber"><AlertTriangle />{t(SA.risky)}</Badge>}
          </div>
          {c.phone && <div className="num mt-0.5 text-xs text-muted-foreground">{c.phone}</div>}
        </div>
        {onClear && <Button type="button" variant="ghost" size="icon-sm" className="-mr-1 -mt-1" onClick={onClear} aria-label={t(SH.changeCustomer)}><X /></Button>}
      </div>
      {(due != null || limit != null) && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {due != null && <span>{due < 0 ? t(SH.creditLabel) : t(SH.dueNow)}: <b className={cn('num', due > 0 && 'text-destructive', due < 0 && 'text-emerald-600 dark:text-emerald-400')}>{money(Math.abs(due))}</b></span>}
          <span>{t(SH.creditLimit)}: <b className="num">{limit != null ? money(limit) : t(SH.noLimit)}</b></span>
        </div>
      )}
      {extra}
    </div>
  );
}

/* ───────── টাকা নেওয়া / ফেরত (customer) ───────── */
interface Ledger {
  customer: { id: number; code: string; name: string; creditLimit: number | null };
  rows: { kind: 'sale' | 'receive' | 'refund'; id: number; code: string; date: string; debit: number; credit: number; note: string | null; balance: number; orderId: number | null }[];
  due: number;
  open: { id: number; code: string; date: string; total: number; paid: number; due: number; age: number }[];
}
export const useLedger = (id: number | null | undefined, enabled = true) =>
  useQuery({ queryKey: ['/customers', id, 'ledger'], queryFn: () => get<Ledger>(`/customers/${id}/ledger`), enabled: !!id && enabled });
export type { Ledger };

const paySchema = z.object({
  customerId: z.string(), orderId: z.string(), date: z.string().min(1, zm(SH.dateRequired)),
  amount: z.string().refine((v) => Number(v) > 0, zm(SH.amountRequired)), accountId: z.string().min(1, zm(SH.accountRequired)), note: z.string().max(500),
});

/**
 * Customer-এর কাছ থেকে বাকি নেওয়া বা জমা টাকা ফেরত।
 * order দিলে সেই বিক্রির বিপরীতে (/orders/:id/payments); নইলে /customer-payments (invoice না বাছলে পুরনো থেকে শোধ)।
 */
export function CustomerPaymentDialog({ open, onOpenChange, customer, kind = 'receive', order }: {
  open: boolean; onOpenChange: (o: boolean) => void; customer?: Customer | null; kind?: 'receive' | 'refund';
  order?: { id: number; code: string; due: number; customer: { id: number; name: string } | null };
}) {
  const { can } = useAuth();
  const invalidate = useInvalidate();
  const acc = useAccounts();
  const [picked, setPicked] = useState<Customer | null>(null);
  const form = useForm({ resolver: zodResolver(paySchema), defaultValues: { customerId: '', orderId: '', date: today(), amount: '', accountId: '', note: '' } });
  const cust = customer ?? picked;
  const cid = order?.customer?.id ?? cust?.id ?? null;
  const ledger = useLedger(cid, open && !order && can('customers.balance'));
  const refund = kind === 'refund';

  useEffect(() => {
    if (!open) return;
    setPicked(null);
    form.reset({ customerId: cid ? String(cid) : '', orderId: '', date: today(), amount: order ? String(order.due) : '', accountId: acc.defaultId, note: '' });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && !form.getValues('accountId') && acc.defaultId) form.setValue('accountId', acc.defaultId); }, [acc.defaultId, open, form]);
  // বাকি/জমা জানা গেলে টাকার ঘরে বসাও (হাতে না বদলালে)
  useEffect(() => {
    if (!open || order || !ledger.data || form.getFieldState('amount').isDirty) return;
    const v = refund ? Math.max(-ledger.data.due, 0) : Math.max(ledger.data.due, 0);
    form.setValue('amount', v ? String(v) : '');
  }, [ledger.data, open]); // eslint-disable-line react-hooks/exhaustive-deps

  const due = ledger.data?.due;
  const openInv = ledger.data?.open ?? [];
  const submit = form.handleSubmit(async (v) => {
    if (!order && !cid) return form.setError('customerId', { message: t(SH.customerRequired) });
    const body = { date: v.date, accountId: Number(v.accountId), amount: Number(v.amount), kind, note: v.note || null };
    try {
      const r = order ? await post<{ code?: string }>(`/orders/${order.id}/payments`, body)
        : await post<{ code: string }>('/customer-payments', { ...body, customerId: cid, orderId: v.orderId ? Number(v.orderId) : null });
      await invalidate(...MONEY_KEYS);
      toast.success(t(refund ? SH.refundedToast(money(body.amount)) : SH.receivedToast(money(body.amount))) + (r?.code ? ` · ${r.code}` : ''));
      onOpenChange(false);
    } catch (e) { applyServerError(form, e); }
  });

  const name = order?.customer?.name ?? cust?.name;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(refund ? SH.refundTitle : SH.receiveTitle)}
      description={order ? t(SH.againstX(order.code)) : name}
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button><Button onClick={submit} loading={form.formState.isSubmitting}>{refund ? <Undo2 /> : <HandCoins />}{t(refund ? SH.refund : SH.receive)}</Button></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {!order && !customer && (
          <Field label={t(SH.customer)} required error={form.formState.errors.customerId?.message}>
            {picked ? <CustomerCard c={picked} onClear={() => { setPicked(null); form.setValue('customerId', ''); form.resetField('amount'); }} />
              : <CustomerSearch autoFocus onPick={(c) => { setPicked(c); form.setValue('customerId', String(c.id)); form.clearErrors('customerId'); form.resetField('amount', { defaultValue: '' }); }} invalid={!!form.formState.errors.customerId} />}
          </Field>
        )}
        {due != null && (
          <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm">
            <span className="text-muted-foreground">{due < 0 ? t(SH.creditLabel) : t(SH.totalDue)}</span>
            <span className={cn('num font-semibold', due > 0 && 'text-destructive', due < 0 && 'text-emerald-600 dark:text-emerald-400')}>{money(Math.abs(due))}</span>
          </div>
        )}
        {order && (
          <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm">
            <span className="text-muted-foreground">{t(SH.invoiceDue)}</span><span className="num font-semibold text-destructive">{money(order.due)}</span>
          </div>
        )}
        {!order && !refund && openInv.length > 0 && (
          <Field label={t(SH.againstInvoice)} hint={t(SH.againstInvoiceHint)}>
            <Select value={form.watch('orderId')} clearable placeholder={t(SH.oldestFirst)}
              onChange={(v) => { form.setValue('orderId', v); const inv = openInv.find((i) => String(i.id) === v); form.setValue('amount', String(inv ? inv.due : Math.max(due ?? 0, 0)), { shouldDirty: true }); }}
              options={openInv.map((i) => ({ value: String(i.id), label: `${i.code} · ${date(i.date)}`, hint: t(SH.dueX(money(i.due))) }))} />
          </Field>
        )}
        {refund && <p className="text-xs text-muted-foreground">{t(SH.refundHint)}</p>}
        <div className="grid grid-cols-2 gap-4">
          <MoneyField form={form} name="amount" label={t(C.amount)} required />
          <DateField form={form} name="date" required />
        </div>
        <SelectField form={form} name="accountId" label={t(refund ? SH.refundFrom : SH.receiveInto)} required options={acc.options} />
        <TextareaField form={form} name="note" label={t(C.note)} rows={2} placeholder={t(C.optional)} />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/* ───────── Customer-এর টাকার তালিকা ───────── */
const accName = (a: CustomerPaymentRow['account']) => (typeof a === 'string' ? a : a?.name ?? '');
export function KindBadge({ kind }: { kind: 'receive' | 'refund' }) {
  return <Badge tone={kind === 'refund' ? 'amber' : 'green'}>{t(kind === 'refund' ? SA.refund : SA.receive)}</Badge>;
}

export function useVoidPayment() {
  const confirm = useConfirm();
  const act = useAction(({ id, reason }: { id: number; reason: string }) => post(`/customer-payments/${id}/void`, { reason }), { invalidate: MONEY_KEYS, success: t(SH.voidedToast) });
  return {
    pending: act.isPending,
    run: async (p: { id: number; code: string; amount: number }) => {
      const r = await confirm({ title: t(SH.voidTitle(p.code)), description: t(SH.voidDesc(money(p.amount))), tone: 'danger', confirmText: t(SH.voidConfirm), reason: { label: t(C.reason), placeholder: t(SH.voidReasonPh) } });
      if (r) act.mutate({ id: p.id, reason: r.reason });
    },
  };
}

export function CustomerPaymentsTable({ state, data, loading, fetching, error, toolbar, hideCustomer, extra }: {
  state: ListState; data?: Page<CustomerPaymentRow>; loading: boolean; fetching: boolean; error: unknown; toolbar?: ReactNode; hideCustomer?: boolean; extra?: Record<string, unknown>;
}) {
  const { can } = useAuth();
  const voidPay = useVoidPayment();
  const columns: Column<CustomerPaymentRow>[] = [
    { id: 'code', header: t(C.number), fixed: true, cell: (p) => <Code>{p.code}</Code>, csv: (p) => p.code },
    { id: 'date', header: t(C.date), sortKey: 'date', cell: (p) => <span className="whitespace-nowrap">{date(p.date)}</span>, csv: (p) => p.date },
    ...(hideCustomer ? [] : [{ id: 'customer', header: t(SH.customer), cell: (p: CustomerPaymentRow) => p.customer ? <Link to={`/customers/${p.customer.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">{p.customer.name}</Link> : <Muted>{t(SA.walkIn)}</Muted>, csv: (p: CustomerPaymentRow) => p.customer?.name }]),
    { id: 'kind', header: t(SH.kind), cell: (p) => <KindBadge kind={p.kind} />, csv: (p) => p.kind },
    { id: 'account', header: t(SA.account), cell: (p) => accName(p.account) || <Muted>—</Muted>, csv: (p) => accName(p.account) },
    { id: 'amount', header: t(C.amount), align: 'right', fixed: true, csv: (p) => (p.kind === 'refund' ? -p.amount : p.amount),
      cell: (p) => <span className={cn('num', p.voidedAt ? 'text-muted-foreground line-through' : 'font-semibold', !p.voidedAt && p.kind === 'refund' && 'text-amber-700 dark:text-amber-400')}>{p.kind === 'refund' ? '− ' : ''}{money(p.amount)}</span> },
    { id: 'invoice', header: t(SH.invoice), cell: (p) => p.order ? <Link to={`/sales?open=${p.order.id}`} onClick={(e) => e.stopPropagation()} className="num text-xs font-medium text-primary hover:underline">{p.order.code}</Link> : <Muted>{t(SH.general)}</Muted>, csv: (p) => p.order?.code },
    { id: 'status', header: '', cell: (p) => p.voidedAt ? <Badge tone="red" title={p.voidReason ?? ''}>{t(SH.voided)}</Badge> : null },
    { id: 'note', header: t(C.note), defaultHidden: true, cell: (p) => <span className="line-clamp-1 max-w-56 text-muted-foreground">{p.voidedAt ? t(SH.voidedX(p.voidReason ?? '')) : p.note ?? '—'}</span>, csv: (p) => p.note },
    { id: 'by', header: t(C.by), defaultHidden: true, cell: (p) => <Muted>{p.createdBy ?? '—'}</Muted>, csv: (p) => p.createdBy },
    {
      id: 'actions', header: '', fixed: true, align: 'right',
      cell: (p) => !p.voidedAt && can('customers.pay') ? (
        <Menu>
          <MenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={t(C.more)}><MoreHorizontal /></Button></MenuTrigger>
          <MenuContent><MenuItem danger onSelect={() => voidPay.run(p)}><Ban />{t(SH.voidConfirm)}</MenuItem></MenuContent>
        </Menu>
      ) : null,
    },
  ];
  return (
    <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={loading} fetching={fetching} error={error}
      getRowId={(p) => p.id} storageKey="customer-payments" toolbar={toolbar} rowClassName={(p) => (p.voidedAt ? 'opacity-60' : undefined)}
      exportCsv={{ filename: 'customer-payments.csv', fetchAll: () => fetchAllPages<CustomerPaymentRow>('/customer-payments', { ...state.params, ...extra }) }} />
  );
}

/* ───────── দোকান/wholesale বিক্রির বিস্তারিত ───────── */
export function SaleSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can } = useAuth();
  const [pay, setPay] = useState(false);
  const [cancel, setCancel] = useState(false);
  const voidPay = useVoidPayment();
  const { data: o, isLoading } = useQuery({ queryKey: ['/orders', id], queryFn: () => get<Order>(`/orders/${id}`), enabled: !!id });
  const done = o?.status === 'completed';

  return (
    <>
      <Sheet open={!!id} onOpenChange={(v) => !v && onClose()} width="max-w-2xl"
        title={o ? t(SH.saleX(o.code)) : t(SH.salesTitle)}
        description={o && <div className="flex flex-wrap items-center gap-2"><ChannelBadge channel={o.channel} /><OrderStatusBadge status={o.status} /><span>{o.customer?.name ?? o.customerName ?? t(SA.walkIn)}</span></div>}
        footer={o && <>
          <Button variant="ghost" onClick={() => openPrint(o.id, 'receipt')}><Printer />{t(SH.printReceipt)}</Button>
          <Button variant="ghost" onClick={() => openPrint(o.id, 'invoice')}><FileText />{t(SH.printInvoice)}</Button>
          {done && can('orders.cancel') && <Button variant="outline" className="text-destructive" onClick={() => setCancel(true)}><Undo2 />{t(SH.cancelSale)}</Button>}
          {done && o.due > 0 && can('customers.pay') && <Button onClick={() => setPay(true)}><HandCoins />{t(SH.takePayment)}</Button>}
        </>}>
        {isLoading || !o ? <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-48" /></div> : (
          <div className="space-y-6">
            {o.status === 'cancelled' && o.cancelReason && <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm"><b>{t(SH.returnReason)}</b> {o.cancelReason}</div>}
            <InfoList cols={3} items={[
              { label: t(SH.customer), value: o.customer ? <Link to={`/customers/${o.customer.id}`} className="text-primary hover:underline">{o.customer.name}</Link> : (o.customerName ?? t(SA.walkIn)) },
              { label: t(C.phone), value: o.customerPhone ? <span className="num">{o.customerPhone}</span> : null },
              { label: t(C.date), value: date(o.date) },
              { label: t(C.warehouse), value: o.warehouse.name },
              { label: t(SH.cashier), value: <>{o.createdBy ?? '—'} <Muted>{dateTime(o.createdAt)}</Muted></> },
              ...(o.note ? [{ label: t(C.note), value: o.note, full: true }] : []),
            ]} />
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-[13px] text-muted-foreground">
                  <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:font-medium"><th className="text-left">{t(C.product)}</th><th className="text-right">{t(C.quantity)}</th><th className="text-right">{t(SH.price)}</th><th className="text-right">{t(C.total)}</th></tr>
                </thead>
                <tbody>
                  {o.items?.map((i) => (
                    <tr key={i.id} className="border-t">
                      <td className="px-3 py-2"><div className="font-medium">{i.variant.productName}{i.variant.name && <span className="text-muted-foreground"> — {i.variant.name}</span>}</div><Muted className="num">{i.variant.sku}</Muted></td>
                      <td className="num px-3 py-2 text-right">{qty(i.quantity)}{i.returnedQty > 0 && <div className="text-xs text-destructive">{t(SH.returnedX(qty(i.returnedQty)))}</div>}</td>
                      <td className="num px-3 py-2 text-right">{money(i.unitPrice)}</td>
                      <td className="num px-3 py-2 text-right font-medium">{money(i.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-6 sm:grid-cols-2">
              <div>
                {o.profit != null && (
                  <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                    <Totals rows={[{ label: t(SH.costOfGoods), value: o.cogs }, { label: t(SH.profit), value: o.profit, tone: o.profit < 0 ? 'red' : 'green' }]} />
                  </div>
                )}
              </div>
              <Totals rows={[
                { label: t(SA.subtotal), value: o.subtotal },
                ...(o.discount ? [{ label: t(SA.discount), value: o.discount, negative: true }] : []),
                { label: t(SA.total), value: o.total, strong: true },
                { label: done || !o.customer ? t(SA.paid) : t(SH.keptAsCredit), value: o.paid, tone: 'green' as const },
                ...(done ? [{ label: t(SA.due), value: o.due, tone: o.due > 0 ? 'red' as const : undefined }] : []),
              ]} />
            </div>
            {!!o.payments?.length && (
              <div>
                <h4 className="mb-2 text-sm font-semibold">{t(SH.payments)}</h4>
                <div className="divide-y rounded-lg border">
                  {o.payments.map((x) => (
                    <div key={x.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm', x.voidedAt && 'opacity-50')}>
                      <Code>{x.code}</Code><span className="whitespace-nowrap">{date(x.date)}</span><KindBadge kind={x.kind} /><Muted>{accName(x.account)}</Muted>
                      {x.voidedAt && <Badge tone="red" title={x.voidReason ?? ''}>{t(SH.voided)}</Badge>}
                      <span className={cn('num ml-auto font-medium', x.voidedAt && 'line-through')}>{x.kind === 'refund' ? '− ' : ''}{money(x.amount)}</span>
                      {!x.voidedAt && can('customers.pay') && (
                        <Button variant="ghost" size="icon-sm" onClick={() => voidPay.run(x)} aria-label={t(SH.voidConfirm)} loading={voidPay.pending}><Ban className="text-muted-foreground" /></Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Sheet>
      {o && <CustomerPaymentDialog open={pay} onOpenChange={setPay} order={{ id: o.id, code: o.code, due: o.due, customer: o.customer }} />}
      {o && <CancelSaleDialog open={cancel} onOpenChange={setCancel} order={o} />}
    </>
  );
}

/** বিক্রি বাতিল = পুরো ফেরত: মাল stock-এ ফেরে; টাকা ফেরত, বা customer থাকলে তার জমা হিসেবে থাকে */
export function CancelSaleDialog({ open, onOpenChange, order: o }: { open: boolean; onOpenChange: (v: boolean) => void; order: Order }) {
  const { can } = useAuth();
  const invalidate = useInvalidate();
  const acc = useAccounts();
  const [reason, setReason] = useState('');
  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const paid = Math.max(o.paid, 0);
  const walkIn = !o.customer;
  const canRefund = can('customers.pay');
  useEffect(() => {
    if (!open) return;
    setReason(''); setTouched(false); setAccountId(acc.defaultId); setAmount(paid > 0 && canRefund ? String(paid) : '');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const amt = Number(amount) || 0;
  const tooMuch = amt > paid + 0.001;
  const walkInShort = walkIn && paid > 0 && Math.abs(amt - paid) > 0.001;

  const submit = async () => {
    setTouched(true);
    if (!reason.trim() || tooMuch || walkInShort) return;
    setBusy(true);
    try {
      await post(`/orders/${o.id}/cancel`, { reason: reason.trim(), refund: amt > 0 ? { accountId: Number(accountId), amount: amt } : null });
      await invalidate(...MONEY_KEYS);
      toast.success(t(SH.cancelledToast(o.code)));
      onOpenChange(false);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(SH.cancelTitle(o.code))} description={t(SH.cancelDesc)}
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.keep)}</Button><Button variant="destructive" onClick={submit} loading={busy}><Undo2 />{t(SH.cancelConfirm)}</Button></>}>
      <div className="space-y-4">
        <Field label={t(C.reason)} required error={touched && !reason.trim() ? t(SH.reasonRequired) : undefined}>
          <textarea className="flex min-h-16 w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-xs focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25"
            value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t(SH.cancelReasonPh)} autoFocus aria-invalid={touched && !reason.trim() ? true : undefined} />
        </Field>
        {paid > 0 && (
          <div className="space-y-3 rounded-lg border p-3">
            <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">{t(SH.paidOnSale)}</span><b className="num">{money(paid)}</b></div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t(SH.refundAmount)} error={tooMuch ? t(SH.refundTooMuch(money(paid))) : walkInShort && touched ? t(SH.walkInFullRefund(money(paid))) : undefined}>
                <NumberInput value={amount} onChange={setAmount} prefix="৳" disabled={!canRefund} invalid={tooMuch || (walkInShort && touched)} />
              </Field>
              <Field label={t(SH.refundFrom)}><Select value={accountId} onChange={setAccountId} options={acc.options} disabled={!canRefund || amt <= 0} /></Field>
            </div>
            <p className={cn('text-xs', walkIn ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground')}>
              {walkIn ? t(SH.walkInRule) : t(SH.creditRule(money(Math.max(paid - amt, 0))))}
            </p>
            {!canRefund && <p className="text-xs text-muted-foreground">{t(SH.noRefundPerm)}</p>}
          </div>
        )}
      </div>
    </Dialog>
  );
}
