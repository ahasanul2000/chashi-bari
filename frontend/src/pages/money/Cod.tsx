import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Ban, CheckCircle2, ClipboardPaste, Download, HandCoins, Truck, XCircle } from 'lucide-react';
import { errMsg, get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAccounts, useAction, useInvalidate } from '@/lib/queries';
import type { CodSummaryRow, CourierPaymentSummary, CourierPayout, MatchLine, UnsettledOrder } from '@/lib/types';
import { cn, date, dateTime, money, today } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, Checkbox, Input, Skeleton, Textarea, Tip } from '@/components/ui/core';
import { Dialog, LineTabs, Select, Sheet, useConfirm } from '@/components/ui/overlay';
import { DataTable, EmptyState, FilterSelect, TableToolbar, fetchAllPages, useListState, useServerList, type Column } from '@/components/data-table';
import { Field, NumberInput } from '@/components/form';
import { Code, InfoList, Muted, Totals } from '@/components/common';
import { OrderStatusBadge, Signed } from '@/components/sales';
import { DatePicker } from '@/components/ui/date-picker';
import { DateRange } from '../stock/Stock';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { F } from '@/i18n/finance';
import { CR } from '@/i18n/courier';

interface Summary { alertDays: number; total: number; rows: CodSummaryRow[] }
const INVALIDATE = ['/cod', '/accounts', '/dashboard', '/reports', '/orders'];
const charges = (o: UnsettledOrder) => o.courierCharge + o.codCharge + o.returnCharge;

export default function Cod() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') === 'payouts' ? 'payouts' : 'unsettled';
  const payoutId = Number(sp.get('payout')) || null;
  const summary = useQuery({ queryKey: ['/cod/summary'], queryFn: () => get<Summary>('/cod/summary') });
  const rows = summary.data?.rows ?? [];
  const visible = rows.filter((r) => r.active || r.receivable || r.inTransit || r.unsettled);
  const courierId = Number(sp.get('courier')) || (visible.find((r) => r.unsettled > 0) ?? visible[0])?.id || null;
  const courier = rows.find((r) => r.id === courierId) ?? null;
  const patch = (p: Record<string, string | null>) => setSp((prev) => { const n = new URLSearchParams(prev); for (const [k, v] of Object.entries(p)) { if (v) n.set(k, v); else n.delete(k); } return n; }, { replace: true });

  return (
    <>
      <PageHeader title={t(F.codTitle)} description={t(F.codSubtitle)} />

      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <Card className="flex flex-col justify-between p-5">
          <div>
            <p className="text-[13px] font-medium text-muted-foreground">{t(F.totalReceivable)}</p>
            {summary.isLoading ? <Skeleton className="mt-2 h-9 w-40" /> : <p className="mt-1 text-3xl font-semibold tracking-tight">{money(summary.data?.total)}</p>}
            <p className="mt-1 text-xs text-muted-foreground">{t(F.receivableHint)}</p>
          </div>
          {summary.data && (
            <div className="mt-4 border-t pt-3 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">{t(F.inTransitCod)}</span><span className="num font-medium">{money(rows.reduce((s, r) => s + r.inTransitCod, 0))}</span></div>
              <div className="mt-1 text-xs text-muted-foreground">{t(F.inTransitX(rows.reduce((s, r) => s + r.inTransit, 0)))}</div>
            </div>
          )}
        </Card>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {summary.isLoading && Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32" />)}
          {summary.data && visible.length === 0 && (
            <Card className="py-10 sm:col-span-full"><EmptyState icon={<Truck className="size-5" />} title={t(F.noCouriers)} description={t(F.noCouriersHint)} /></Card>
          )}
          {visible.map((r) => (
            <button key={r.id} type="button" onClick={() => patch({ courier: String(r.id), tab: null })} aria-pressed={r.id === courierId}
              className={cn('rounded-xl border bg-card p-4 text-left shadow-xs transition hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                r.id === courierId && 'border-primary ring-1 ring-primary')}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.name}</p>
                  <p className="text-xs capitalize text-muted-foreground">{r.provider}{!r.active && ` · ${t(C.inactive)}`}</p>
                </div>
                {r.overdue > 0 && <Badge tone="red"><AlertTriangle />{r.overdue}</Badge>}
              </div>
              <p className="mt-3 text-xl font-semibold tracking-tight">{money(r.receivable)}</p>
              {r.provider === 'steadfast' && r.active && <CourierBalance id={r.id} />}
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                <span>{t(F.unsettledX(r.unsettled))}</span>
                <span>{t(F.inTransitX(r.inTransit))} · {money(r.inTransitCod)}</span>
              </div>
              {r.overdue > 0 && summary.data && <p className="mt-1.5 text-xs font-medium text-destructive">{t(F.overdueX(r.overdue, summary.data.alertDays))}</p>}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-4 mt-8">
        <LineTabs value={tab} onChange={(v) => patch({ tab: v === 'payouts' ? 'payouts' : null })}
          items={[{ value: 'unsettled', label: courier ? `${t(F.tabUnsettled)} — ${courier.name}` : t(F.tabUnsettled), count: courier?.unsettled }, { value: 'payouts', label: t(F.tabPayouts) }]} />
      </div>
      {tab === 'unsettled' ? (
        courier ? <Unsettled key={courier.id} courier={courier} alertDays={summary.data?.alertDays ?? 7} />
          : !summary.isLoading && <Card className="py-14"><EmptyState icon={<Truck className="size-5" />} title={t(F.pickCourier)} /></Card>
      ) : <Payouts couriers={rows} onOpen={(id) => patch({ payout: String(id) })} />}

      <PayoutSheet id={payoutId} onClose={() => patch({ payout: null })} />
    </>
  );
}

/* ───────── মেলানো বাকি অর্ডার ───────── */
function Unsettled({ courier, alertDays }: { courier: CodSummaryRow; alertDays: number }) {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['/cod/unsettled', courier.id], queryFn: () => get<UnsettledOrder[]>('/cod/unsettled', { courierId: courier.id }) });
  const list = useMemo(() => q.data ?? [], [q.data]);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [paying, setPaying] = useState(false);
  const [matching, setMatching] = useState<'paste' | 'payments' | null>(null);
  /** courier-এর হিসাবে প্রতিটা অর্ডারের অংক (payment API থেকে) — আমাদের সাথে তুলনা */
  const [cmp, setCmp] = useState<{ amounts: Record<number, number>; reference: string | null } | null>(null);
  useEffect(() => { setSel((s) => new Set([...s].filter((id) => list.some((o) => o.id === id)))); }, [list]);
  const hasCmp = !!cmp && Object.keys(cmp.amounts).length > 0;
  const chosen = list.filter((o) => sel.has(o.id));
  const sum = chosen.reduce((s, o) => s + o.net, 0);
  const all = list.length > 0 && sel.size === list.length;
  const toggle = (id: number, v: boolean) => setSel((s) => { const n = new Set(s); if (v) n.add(id); else n.delete(id); return n; });
  const th = 'h-10 whitespace-nowrap px-3 text-left text-[13px] font-semibold text-muted-foreground';

  if (q.isLoading) return <Skeleton className="h-64" />;
  if (!list.length) return <Card className="py-14"><EmptyState icon={<CheckCircle2 className="size-5" />} title={t(F.allSettled)} description={t(F.allSettledHint)} /></Card>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setMatching('paste')}><ClipboardPaste />{t(CR.pasteMatch)}</Button>
        {courier.provider === 'steadfast' && <Button size="sm" variant="outline" onClick={() => setMatching('payments')}><Download />{t(CR.fetchPayments)}</Button>}
        {hasCmp && <Button size="sm" variant="ghost" onClick={() => setCmp(null)}><XCircle />{t(CR.clearCompare)}</Button>}
      </div>
      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/60">
              <tr className="border-b">
                <th className="w-10 px-3"><Checkbox aria-label={t(C.allOnPage)} checked={all ? true : sel.size ? 'indeterminate' : false} onCheckedChange={(v) => setSel(v ? new Set(list.map((o) => o.id)) : new Set())} /></th>
                <th className={th}>{t(F.order)}</th>
                <th className={th}>{t(C.status)}</th>
                <th className={th}>{t(F.deliveredOn)}</th>
                <th className={th}>{t(F.customer)}</th>
                <th className={cn(th, 'text-right')}>{t(F.collected)}</th>
                <th className={cn(th, 'text-right')}><Tip content={t(F.chargesTip)}><span className="cursor-help underline decoration-dotted underline-offset-4">{t(F.charges)}</span></Tip></th>
                <th className={cn(th, 'text-right')}>{t(F.netOwed)}</th>
                {hasCmp && <th className={cn(th, 'text-right')}>{t(CR.courierSays)}</th>}
              </tr>
            </thead>
            <tbody>
              {list.map((o) => (
                <tr key={o.id} data-selected={sel.has(o.id) || undefined} className="border-b last:border-0 hover:bg-muted/40 data-[selected]:bg-primary/5">
                  <td className="px-3 py-2.5"><Checkbox aria-label={o.code} checked={sel.has(o.id)} onCheckedChange={(v) => toggle(o.id, v === true)} /></td>
                  <td className="px-3 py-2.5">
                    <Link to={`/orders?open=${o.id}`} className="num whitespace-nowrap text-xs font-medium text-primary hover:underline">{o.code}</Link>
                    {o.trackingCode && <div className="num text-[11px] text-muted-foreground">{o.trackingCode}</div>}
                  </td>
                  <td className="px-3 py-2.5"><OrderStatusBadge status={o.status} /></td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    {date(o.saleDate)} <span className={cn('num ml-1 text-xs', o.overdue ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{t(F.ageDays(o.age))}</span>
                    {o.overdue && <AlertTriangle className="ml-1 inline size-3.5 text-destructive" aria-label={t(F.overdueX(1, alertDays))} />}
                  </td>
                  <td className="max-w-48 truncate px-3 py-2.5">{o.customerName ?? '—'}</td>
                  <td className="num px-3 py-2.5 text-right">{money(o.codCollected ?? 0)}</td>
                  <td className="num px-3 py-2.5 text-right text-muted-foreground">{money(charges(o))}</td>
                  <td className="px-3 py-2.5 text-right font-medium"><Signed v={o.net} /></td>
                  {hasCmp && <td className="whitespace-nowrap px-3 py-2.5 text-right">{cmp!.amounts[o.id] != null ? <CmpCell ours={o.net} theirs={cmp!.amounts[o.id]} /> : <Muted>—</Muted>}</td>}
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t bg-muted/40">
              <tr>
                <td colSpan={7} className="px-3 py-2.5 text-sm">{sel.size ? t(F.selectedSum(sel.size)) : t(F.total)}</td>
                <td className="px-3 py-2.5 text-right font-semibold"><Signed v={sel.size ? sum : list.reduce((s, o) => s + o.net, 0)} /></td>
                {hasCmp && <td className="px-3 py-2.5 text-right font-semibold"><Signed v={Math.round(Object.values(cmp!.amounts).reduce((s, v) => s + v, 0) * 100) / 100} /></td>}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      {can('cod.payout') && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-3 rounded-xl border bg-card/95 px-4 py-3 shadow-lg backdrop-blur">
          <span className="mr-auto text-sm text-muted-foreground">{sel.size ? t(F.selectedSum(sel.size)) : t(F.selectToPay)}</span>
          {sel.size > 0 && <span className="num text-lg font-semibold"><Signed v={sum} /></span>}
          <Button disabled={!sel.size} onClick={() => setPaying(true)}><HandCoins />{t(F.recordPayout)}</Button>
        </div>
      )}
      <PayoutDialog open={paying} onOpenChange={setPaying} courier={courier} orders={chosen} courierAmounts={cmp?.amounts} reference={cmp?.reference ?? null} onDone={() => { setSel(new Set()); setCmp(null); }} />
      <MatchDialog mode={matching} courier={courier} unsettled={list} onClose={() => setMatching(null)}
        onApply={(ids, amounts, reference) => {
          setSel(new Set(ids));
          setCmp(amounts && Object.keys(amounts).length ? { amounts, reference } : null);
          setMatching(null);
          toast.success(t(CR.matchedX(ids.length)));
        }} />
    </div>
  );
}

function PayoutDialog({ open, onOpenChange, courier, orders, onDone, courierAmounts, reference: initRef }: { open: boolean; onOpenChange: (o: boolean) => void; courier: CodSummaryRow; orders: UnsettledOrder[]; onDone: () => void; courierAmounts?: Record<number, number>; reference?: string | null }) {
  const acc = useAccounts();
  const invalidate = useInvalidate();
  const [d, setD] = useState(today());
  const [accountId, setAccountId] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setD(today()); setReference(initRef ?? ''); setNote('');
    setAccountId(String(acc.list.find((a) => a.type === 'bank' || a.type === 'mobile')?.id ?? acc.defaultId));
    setAmounts(Object.fromEntries(orders.map((o) => [o.id, String(courierAmounts?.[o.id] ?? o.net)])));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const expected = orders.reduce((s, o) => s + o.net, 0);
  const total = Math.round(orders.reduce((s, o) => s + (Number(amounts[o.id]) || 0), 0) * 100) / 100;
  const diff = Math.round((total - expected) * 100) / 100;

  const save = async () => {
    if (!accountId) return toast.error(t(F.chooseAccount));
    setBusy(true);
    try {
      const r = await post<{ code: string }>('/cod/payouts', { date: d, courierId: courier.id, accountId: Number(accountId), reference: reference.trim() || null, note: note.trim() || null, items: orders.map((o) => ({ orderId: o.id, amount: Number(amounts[o.id]) || 0 })) });
      await invalidate(...INVALIDATE);
      toast.success(t(F.payoutSaved(r.code, money(total))));
      onDone(); onOpenChange(false);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="lg" title={t(F.payoutTitle(courier.name))} description={t(F.payoutDesc)}
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button><Button onClick={save} loading={busy}><HandCoins />{t(F.recordPayout)} · {money(total)}</Button></>}>
      <div className="space-y-4">
        {courierAmounts && orders.some((o) => courierAmounts[o.id] != null) && <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:bg-sky-950/40 dark:text-sky-200">{t(CR.courierAmountHint)}</p>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t(C.date)} required><DatePicker value={d} onChange={(v) => setD(v || today())} max={today()} aria-label={t(C.date)} /></Field>
          <Field label={t(F.intoAccount)} required><Select value={accountId} onChange={setAccountId} options={acc.options} /></Field>
          <Field label={t(F.courierInvoice)} htmlFor="po-ref"><Input id="po-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={t(F.courierInvoicePh)} maxLength={80} className="num" /></Field>
        </div>
        <div className="relative max-h-[40vh] overflow-y-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-[13px] text-muted-foreground">
              <tr><th className="px-3 py-2 text-left font-medium">{t(F.order)}</th><th className="px-3 py-2 text-right font-medium">{t(F.expected)}</th><th className="w-36 px-3 py-2 text-right font-medium">{t(F.received)}</th></tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-t">
                  <td className="px-3 py-1.5"><span className="num text-xs font-medium">{o.code}</span> <Muted className="ml-1">{o.customerName}</Muted></td>
                  <td className="px-3 py-1.5 text-right"><Signed v={o.net} /></td>
                  <td className="px-3 py-1.5"><NumberInput value={amounts[o.id]} onChange={(v) => setAmounts((a) => ({ ...a, [o.id]: v }))} allowNegative prefix="৳" className="h-8" aria-label={o.code} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_16rem]">
          <Field label={t(C.note)} htmlFor="po-note"><Textarea id="po-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder={t(F.payoutNotePh)} /></Field>
          <div className="self-end rounded-lg bg-muted/60 p-3">
            <Totals rows={[{ label: t(F.expected), value: expected }, { label: t(F.received), value: total, strong: true }]} />
            <p className={cn('mt-2 text-right text-xs font-medium', diff < 0 ? 'text-destructive' : diff > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400')}>
              {diff < 0 ? t(F.diffShort(money(-diff))) : diff > 0 ? t(F.diffOver(money(diff))) : t(F.diffNone)}
            </p>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/* ───────── payout-এর তালিকা ───────── */
function Payouts({ couriers, onOpen }: { couriers: CodSummaryRow[]; onOpen: (id: number) => void }) {
  const state = useListState({ prefix: 'po', filterKeys: ['courierId', 'from', 'to'] });
  const { data, isLoading, isFetching, error } = useServerList<CourierPayout>('/cod/payouts', state);
  const columns: Column<CourierPayout>[] = [
    { id: 'code', header: t(C.number), fixed: true, cell: (p) => <Code>{p.code}</Code>, csv: (p) => p.code },
    { id: 'date', header: t(C.date), cell: (p) => <span className="whitespace-nowrap">{date(p.date)}</span>, csv: (p) => p.date },
    { id: 'courier', header: t(F.courier), cell: (p) => <span className="font-medium">{p.courier.name}</span>, csv: (p) => p.courier.name },
    { id: 'reference', header: t(F.courierInvoice), cell: (p) => p.reference ? <span className="num text-xs">{p.reference}</span> : <Muted>—</Muted>, csv: (p) => p.reference },
    { id: 'orders', header: t(F.ordersCount), align: 'right', cell: (p) => p.itemCount ?? '—', csv: (p) => p.itemCount },
    { id: 'amount', header: t(C.amount), align: 'right', fixed: true, cell: (p) => <span className={p.voidedAt ? 'text-muted-foreground line-through' : 'font-semibold'}>{money(p.amount)}</span>, csv: (p) => p.amount },
    { id: 'account', header: t(F.intoAccount), cell: (p) => p.account.name, csv: (p) => p.account.name },
    { id: 'status', header: '', cell: (p) => (p.voidedAt ? <Badge tone="red" title={p.voidReason ?? ''}>{t(F.voided)}</Badge> : null) },
    { id: 'by', header: t(C.by), defaultHidden: true, cell: (p) => <Muted>{p.createdBy ?? '—'}</Muted>, csv: (p) => p.createdBy },
  ];
  return (
    <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
      getRowId={(p) => p.id} onRowClick={(p) => onOpen(p.id)} storageKey="cod-payouts" rowClassName={(p) => (p.voidedAt ? 'opacity-60' : undefined)}
      empty={state.activeFilters || state.q ? undefined : <EmptyState icon={<HandCoins className="size-5" />} title={t(F.noPayouts)} />}
      exportCsv={{ filename: 'courier-payouts.csv', fetchAll: () => fetchAllPages<CourierPayout>('/cod/payouts', state.params) }}
      toolbar={<TableToolbar state={state} searchPlaceholder={t(F.payoutsSearchPh)} filters={<>
        <FilterSelect state={state} name="courierId" placeholder={t(F.allCouriers)} options={couriers.map((c) => ({ value: String(c.id), label: c.name }))} />
        <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
      </>} />} />
  );
}

function PayoutSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const { data: p, isLoading } = useQuery({ queryKey: ['/cod/payouts', id], queryFn: () => get<CourierPayout>(`/cod/payouts/${id}`), enabled: !!id });
  const voidP = useAction((reason: string) => post(`/cod/payouts/${id}/void`, { reason }), { invalidate: INVALIDATE, success: t(F.voidedToast) });
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()} width="max-w-2xl" title={p ? t(F.payoutX(p.code)) : t(F.tabPayouts)}
      description={p && <span className="flex items-center gap-2">{p.courier.name}{p.voidedAt && <Badge tone="red">{t(F.voided)}</Badge>}</span>}
      footer={p && !p.voidedAt && can('cod.payout') ? (
        <Button variant="outline" className="text-destructive" loading={voidP.isPending} onClick={async () => {
          const r = await confirm({ title: t(F.voidPayoutTitle(p.code)), description: t(F.voidPayoutDesc), tone: 'danger', confirmText: t(F.voidAction), reason: { label: t(C.reason), placeholder: t(F.voidPayoutReasonPh) } });
          if (r) voidP.mutate(r.reason);
        }}><Ban />{t(F.voidAction)}</Button>
      ) : undefined}>
      {isLoading || !p ? <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-48" /></div> : (
        <div className="space-y-5">
          <p className={cn('text-3xl font-semibold tracking-tight', p.voidedAt && 'text-muted-foreground line-through')}>{money(p.amount)}</p>
          {p.voidedAt && <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">{t(F.voidedX(p.voidReason ?? ''))}</div>}
          <InfoList cols={3} items={[
            { label: t(C.date), value: date(p.date) },
            { label: t(F.intoAccount), value: can('accounts.view') ? <Link to={`/accounts/${p.account.id}`} className="text-primary hover:underline">{p.account.name}</Link> : p.account.name },
            { label: t(F.courierInvoice), value: p.reference },
            { label: t(C.by), value: <>{p.createdBy ?? '—'} <Muted>{dateTime(p.createdAt)}</Muted></> },
            ...(p.note ? [{ label: t(C.note), value: p.note, full: true }] : []),
          ]} />
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-[13px] text-muted-foreground">
                <tr><th className="px-3 py-2 text-left font-medium">{t(F.order)}</th><th className="px-3 py-2 text-left font-medium">{t(C.status)}</th><th className="px-3 py-2 text-left font-medium">{t(F.customer)}</th><th className="px-3 py-2 text-right font-medium">{t(C.amount)}</th></tr>
              </thead>
              <tbody>
                {p.items?.map((i) => (
                  <tr key={i.id} className="border-t">
                    <td className="px-3 py-2"><Link to={`/orders?open=${i.order.id}`} className="num text-xs font-medium text-primary hover:underline">{i.order.code}</Link>{i.order.trackingCode && <div className="num text-[11px] text-muted-foreground">{i.order.trackingCode}</div>}</td>
                    <td className="px-3 py-2"><OrderStatusBadge status={i.order.status} /></td>
                    <td className="px-3 py-2">{i.order.customerName ?? '—'}<div className="text-xs text-muted-foreground">{date(i.order.saleDate)}</div></td>
                    <td className="px-3 py-2 text-right font-medium"><Signed v={i.amount} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t bg-muted/40"><tr><td colSpan={3} className="px-3 py-2 font-medium">{t(F.total)}</td><td className="px-3 py-2 text-right font-semibold"><Signed v={p.amount} /></td></tr></tfoot>
            </table>
          </div>
        </div>
      )}
    </Sheet>
  );
}

/* ───────── courier-এর হিসাব মেলানো ───────── */
function CourierBalance({ id }: { id: number }) {
  const q = useQuery({ queryKey: ['/couriers/balance', id], queryFn: () => get<{ balance: number | null; error?: string }>(`/couriers/${id}/balance`), staleTime: 5 * 60_000, retry: false });
  if (q.data?.balance == null) return null;
  return <p className="mt-1 text-xs text-muted-foreground">{t(CR.courierBalance)}: <span className="num font-medium text-foreground">{money(q.data.balance)}</span></p>;
}

function CmpCell({ ours, theirs }: { ours: number; theirs: number }) {
  const diff = Math.round((theirs - ours) * 100) / 100;
  return (
    <span className="inline-flex flex-col items-end">
      <Signed v={theirs} className="font-medium" />
      {diff !== 0 && <span className={cn('num text-[11px]', diff < 0 ? 'text-destructive' : 'text-amber-600 dark:text-amber-400')}>{t(CR.diffX(money(diff)))}</span>}
    </span>
  );
}

const lineCode = (l: MatchLine) => l.trackingCode ?? l.consignmentId ?? l.invoice ?? '?';

function MatchDialog({ mode, courier, unsettled, onClose, onApply }: {
  mode: 'paste' | 'payments' | null; courier: CodSummaryRow; unsettled: UnsettledOrder[]; onClose: () => void;
  onApply: (ids: number[], amounts: Record<number, number> | null, reference: string | null) => void;
}) {
  const [text, setText] = useState('');
  const [lines, setLines] = useState<MatchLine[] | null>(null);
  const [payment, setPayment] = useState<CourierPaymentSummary | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (mode) { setText(''); setLines(null); setPayment(null); } }, [mode]);
  const pays = useQuery({ queryKey: ['/couriers/payments', courier.id], queryFn: () => get<{ supported: boolean; rows: CourierPaymentSummary[] }>(`/couriers/${courier.id}/payments`), enabled: mode === 'payments', retry: false });

  const run = async (fn: () => Promise<MatchLine[]>) => {
    setBusy(true);
    try { setLines(await fn()); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const doPaste = () => text.trim() && run(() => post<MatchLine[]>(`/couriers/${courier.id}/match`, { text }));
  const doPayment = (p: CourierPaymentSummary) => { setPayment(p); void run(() => get<MatchLine[]>(`/couriers/${courier.id}/payments/${encodeURIComponent(p.id)}`)); };

  const inList = new Set(unsettled.map((o) => o.id));
  const matched = (lines ?? []).filter((l) => l.order && inList.has(l.order.id));
  const ids = [...new Set(matched.map((l) => l.order!.id))];
  const settled = (lines ?? []).filter((l) => l.order?.settled);
  const notInList = (lines ?? []).filter((l) => l.order && !l.order.settled && !inList.has(l.order.id));
  const notFound = (lines ?? []).filter((l) => !l.order);
  const amounts: Record<number, number> = {};
  for (const l of matched) if (l.amount != null) amounts[l.order!.id] = Math.round(((amounts[l.order!.id] ?? 0) + l.amount) * 100) / 100;

  const apply = () => onApply(ids, mode === 'payments' ? amounts : null, mode === 'payments' && payment ? payment.id : null);
  const back = () => { setLines(null); setPayment(null); };
  const title = mode === 'payments' ? t(CR.paymentsTitle(courier.name)) : t(CR.pasteTitle(courier.name));
  return (
    <Dialog open={!!mode} onOpenChange={(o) => !o && onClose()} size="lg" title={title} description={mode === 'payments' ? t(CR.paymentsDesc) : t(CR.pasteDesc)}
      footer={lines ? <>
        <Button variant="outline" className="mr-auto" onClick={back}>{t(C.back)}</Button>
        <Button onClick={apply} disabled={!ids.length}><CheckCircle2 />{t(CR.selectMatched(ids.length))}</Button>
      </> : mode === 'paste' ? <>
        <Button variant="outline" onClick={onClose}>{t(C.cancel)}</Button>
        <Button onClick={doPaste} loading={busy} disabled={!text.trim()}>{t(CR.matchBtn)}</Button>
      </> : <Button variant="outline" onClick={onClose}>{t(C.close)}</Button>}>
      {lines ? (
        <div className="space-y-3">
          {payment && <p className="text-sm font-medium">{t(CR.paymentLinesX(payment.id))} · {date(payment.date)} · <span className="num">{money(payment.amount)}</span></p>}
          {!lines.length && <p className="py-6 text-center text-sm text-muted-foreground">{mode === 'payments' ? t(CR.emptyPayment) : t(CR.matchNone)}</p>}
          {ids.length > 0 && (
            <div className="rounded-lg border">
              <div className="flex items-center gap-2 border-b bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"><CheckCircle2 className="size-4" />{t(CR.matchedX(ids.length))}</div>
              <ul className="max-h-60 divide-y overflow-y-auto text-sm">
                {matched.map((l, i) => {
                  const o = unsettled.find((x) => x.id === l.order!.id)!;
                  return (
                    <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-1.5">
                      <Code>{o.code}</Code><span className="num text-xs text-muted-foreground">{lineCode(l)}</span>
                      <span className="min-w-0 truncate">{o.customerName}</span>
                      <span className="ml-auto whitespace-nowrap text-right"><Signed v={o.net} />{l.amount != null && <span className="ml-2 text-xs text-muted-foreground">{t(CR.courierSays)}: <span className="num">{money(l.amount)}</span></span>}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <CodeList tone="amber" title={t(CR.alreadySettledX(settled.length))} items={settled.map((l) => `${l.order!.code} (${lineCode(l)})`)} />
          <CodeList tone="amber" title={t(CR.notInListX(notInList.length))} items={notInList.map((l) => `${l.order!.code} (${lineCode(l)})`)} />
          <CodeList tone="red" title={t(CR.notFoundX(notFound.length))} items={notFound.map(lineCode)} />
        </div>
      ) : mode === 'paste' ? (
        <Field label={t(CR.pasteMatch)} htmlFor="cod-paste">
          <Textarea id="cod-paste" autoFocus rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={t(CR.pastePh)} className="num font-mono text-xs"
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void doPaste(); } }} />
        </Field>
      ) : pays.isLoading || busy ? <div className="space-y-2"><Skeleton className="h-12" /><Skeleton className="h-12" /></div>
        : pays.isError ? <p className="text-sm text-destructive">{errMsg(pays.error)}</p>
          : !pays.data?.supported ? <p className="text-sm text-muted-foreground">{t(CR.paymentsUnsupported)}</p>
            : !pays.data.rows.length ? <EmptyState icon={<HandCoins className="size-5" />} title={t(CR.noPayments)} />
              : (
                <ul className="divide-y rounded-lg border">
                  {pays.data.rows.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => doPayment(p)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left text-sm hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none">
                        <span className="num font-medium">{p.id}</span>
                        <span className="text-muted-foreground">{date(p.date)}</span>
                        {p.count != null && <Muted>{t(CR.parcelsX(p.count))}</Muted>}
                        <span className="num ml-auto font-semibold">{money(p.amount)}</span>
                        <span className="text-xs font-medium text-primary">{t(CR.pickPayment)} →</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
    </Dialog>
  );
}

function CodeList({ title, items, tone }: { title: string; items: string[]; tone: 'amber' | 'red' }) {
  if (!items.length) return null;
  return (
    <div className={cn('rounded-lg border px-3 py-2 text-sm', tone === 'red' ? 'border-destructive/30 bg-destructive/5' : 'border-amber-300/60 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40')}>
      <div className="font-medium">{title}</div>
      <p className="num mt-1 break-words text-xs text-muted-foreground">{items.join(', ')}</p>
    </div>
  );
}
