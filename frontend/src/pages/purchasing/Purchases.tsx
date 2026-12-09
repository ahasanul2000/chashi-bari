import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { HandCoins, Plus, Printer, XCircle } from 'lucide-react';
import { get, post, type Page } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useWarehouses } from '@/lib/queries';
import type { Purchase, Supplier } from '@/lib/types';
import { cn, date, dateTime, money, qty } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Badge, Button, Skeleton } from '@/components/ui/core';
import { Combobox } from '@/components/ui/combobox';
import { Sheet, useConfirm } from '@/components/ui/overlay';
import { DataTable, FilterSelect, TableToolbar, fetchAllPages, useListState, useServerList, type Column } from '@/components/data-table';
import { Code, DocStatus, InfoList, Muted, Totals } from '@/components/common';
import { DateRange } from '../stock/Stock';
import { PaymentDialog } from './SupplierPayments';

export function useSupplierOptions(enabled = true) {
  const q = useQuery({ queryKey: ['/suppliers', 'options'], queryFn: () => get<Page<Supplier>>('/suppliers', { pageSize: 500, sort: 'name:asc' }), enabled, staleTime: 60_000 });
  return { ...q, options: (q.data?.rows ?? []).filter((s) => s.active).map((s) => ({ value: String(s.id), label: s.name, hint: s.code })), all: q.data?.rows ?? [] };
}

export default function Purchases() {
  const [sp, setSp] = useSearchParams();
  const openId = sp.get('open');
  const { can } = useAuth();
  const showBal = can('suppliers.balance');
  const state = useListState({ defaultSort: 'date:desc', filterKeys: ['supplierId', 'warehouseId', 'status', 'from', 'to'] });
  const { data, isLoading, isFetching, error } = useServerList<Purchase>('/purchases', state);
  const wh = useWarehouses({ onlyMine: true });
  const suppliers = useSupplierOptions();
  const open = (id: number | null) => setSp((p) => { const n = new URLSearchParams(p); if (id) n.set('open', String(id)); else n.delete('open'); return n; }, { replace: true });

  const columns: Column<Purchase>[] = [
    { id: 'code', header: 'নম্বর', sortKey: 'code', fixed: true, cell: (p) => <Code>{p.code}</Code>, csv: (p) => p.code },
    { id: 'date', header: 'তারিখ', sortKey: 'date', cell: (p) => <span className="whitespace-nowrap">{date(p.date)}</span>, csv: (p) => p.date },
    { id: 'supplier', header: 'Supplier', sortKey: 'supplier', fixed: true, cell: (p) => <div><div className="font-medium">{p.supplier.name}</div>{p.supplierInvoiceNo && <Muted>চালান {p.supplierInvoiceNo}</Muted>}</div>, csv: (p) => p.supplier.name },
    { id: 'warehouse', header: 'গুদাম', cell: (p) => p.warehouse.name, csv: (p) => p.warehouse.name },
    { id: 'items', header: 'পণ্য', align: 'right', defaultHidden: true, cell: (p) => `${p.itemCount ?? 0}টা` },
    { id: 'total', header: 'মোট', sortKey: 'total', align: 'right', cell: (p) => <span className={cn('font-medium', p.status === 'cancelled' && 'line-through text-muted-foreground')}>{money(p.total)}</span>, csv: (p) => p.total },
    ...(showBal ? [
      { id: 'paid', header: 'দেওয়া', align: 'right' as const, cell: (p: Purchase) => money(p.paid), csv: (p: Purchase) => p.paid },
      {
        id: 'due', header: 'বাকি', align: 'right' as const, csv: (p: Purchase) => p.due,
        cell: (p: Purchase) => p.status === 'cancelled' ? <Muted>—</Muted> : (p.due ?? 0) > 0 ? <span className="font-medium text-destructive">{money(p.due)}</span> : <Badge tone="green">পরিশোধ</Badge>,
      },
    ] : []),
    { id: 'status', header: 'অবস্থা', cell: (p) => <DocStatus status={p.status} />, csv: (p) => p.status },
    { id: 'by', header: 'কে লিখেছে', defaultHidden: true, cell: (p) => <Muted>{p.createdBy ?? '—'}</Muted> },
  ];

  return (
    <>
      <PageHeader title="কেনা" description="Supplier থেকে মাল কেনার হিসাব — কেনা লিখলেই stock বাড়ে"
        actions={<Can perm="purchases.create"><Button asChild><Link to="/purchases/new"><Plus />নতুন কেনা</Link></Button></Can>} />
      <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(p) => p.id} onRowClick={(p) => open(p.id)} storageKey="purchases"
        rowClassName={(p) => (p.status === 'cancelled' ? 'opacity-60' : undefined)}
        exportCsv={{ filename: 'purchases.csv', fetchAll: () => fetchAllPages<Purchase>('/purchases', state.params) }}
        toolbar={<TableToolbar state={state} searchPlaceholder="নম্বর, supplier বা চালান…" filters={<>
          <Combobox value={state.filters.supplierId} onChange={(v) => state.setFilter('supplierId', v)} options={suppliers.all.map((s) => ({ value: String(s.id), label: s.name }))} placeholder="সব supplier" clearable className="w-44" />
          {wh.list.length > 1 && <FilterSelect state={state} name="warehouseId" placeholder="সব গুদাম" options={wh.options} />}
          <FilterSelect state={state} name="status" placeholder="সব অবস্থা" options={[{ value: 'received', label: 'গ্রহণ হয়েছে' }, { value: 'cancelled', label: 'বাতিল' }]} />
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
        </>} />} />
      <PurchaseSheet id={openId ? Number(openId) : null} onClose={() => open(null)} />
    </>
  );
}

export function PurchaseSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const [pay, setPay] = useState(false);
  const { data: p, isLoading } = useQuery({ queryKey: ['/purchases', id], queryFn: () => get<Purchase>(`/purchases/${id}`), enabled: !!id });
  const cancel = useAction((reason: string) => post(`/purchases/${id}/cancel`, { reason }), {
    invalidate: ['/purchases', '/stock', '/products', '/suppliers', '/supplier-payments', '/dashboard'], success: 'কেনা বাতিল হয়েছে, stock কমেছে',
  });
  const showCost = can('products.cost');
  const showBal = can('suppliers.balance');

  return (
    <>
      <Sheet open={!!id} onOpenChange={(o) => !o && onClose()} width="max-w-2xl"
        title={p ? `কেনা ${p.code}` : 'কেনা'} description={p && <div className="flex items-center gap-2"><DocStatus status={p.status} /><span>{p.supplier.name}</span></div>}
        footer={p && <>
          <Button variant="ghost" onClick={() => window.print()}><Printer />Print</Button>
          {p.status === 'received' && can('purchases.cancel') && <Button variant="outline" className="text-destructive" loading={cancel.isPending} onClick={async () => {
            const r = await confirm({
              title: 'কেনা বাতিল করবেন?', tone: 'danger', confirmText: 'বাতিল করুন', reason: { label: 'বাতিলের কারণ', placeholder: 'যেমন: মাল ফেরত দেওয়া হয়েছে' },
              description: 'এই কেনার মাল stock থেকে কমে যাবে। যে টাকা দেওয়া হয়েছে তা supplier-এর কাছে অগ্রিম হিসেবে থাকবে।',
            });
            if (r) cancel.mutate(r.reason);
          }}><XCircle />বাতিল</Button>}
          {p.status === 'received' && showBal && can('suppliers.pay') && (p.due ?? 0) > 0 && <Button onClick={() => setPay(true)}><HandCoins />টাকা দিন</Button>}
        </>}>
        {isLoading || !p ? <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-48" /></div> : (
          <div className="space-y-6">
            {p.status === 'cancelled' && p.cancelReason && <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm"><b>বাতিলের কারণ:</b> {p.cancelReason}</div>}
            <InfoList cols={3} items={[
              { label: 'Supplier', value: <Link to={`/suppliers/${p.supplier.id}`} className="text-primary hover:underline">{p.supplier.name}</Link> },
              { label: 'গুদাম', value: p.warehouse.name }, { label: 'তারিখ', value: date(p.date) },
              { label: 'Supplier-এর চালান', value: p.supplierInvoiceNo }, { label: 'লিখেছেন', value: <>{p.createdBy ?? '—'} <Muted>{dateTime(p.createdAt)}</Muted></> },
              ...(p.note ? [{ label: 'নোট', value: p.note, full: true }] : []),
            ]} />
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-[13px] text-muted-foreground">
                  <tr><th className="px-3 py-2 text-left font-medium">পণ্য</th><th className="px-3 py-2 text-right font-medium">পরিমাণ</th><th className="px-3 py-2 text-right font-medium">দর</th><th className="px-3 py-2 text-right font-medium">মোট</th>{showCost && <th className="px-3 py-2 text-right font-medium">আসল খরচ</th>}</tr>
                </thead>
                <tbody>
                  {p.items?.map((i) => (
                    <tr key={i.id} className="border-t">
                      <td className="px-3 py-2"><div className="font-medium">{i.variant.productName}{i.variant.name && <span className="text-muted-foreground"> — {i.variant.name}</span>}</div><Muted className="num">{i.variant.sku}</Muted></td>
                      <td className="num px-3 py-2 text-right">{qty(i.quantity)}</td>
                      <td className="num px-3 py-2 text-right">{money(i.unitPrice)}</td>
                      <td className="num px-3 py-2 text-right font-medium">{money(i.lineTotal)}</td>
                      {showCost && <td className="num px-3 py-2 text-right text-muted-foreground">{money(i.landedUnitCost)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {showCost && <p className="-mt-4 text-xs text-muted-foreground">আসল খরচ = দর + গাড়িভাড়া/অন্যান্য খরচের ভাগ − ছাড়ের ভাগ। এটাই stock-এর গড় দামে যোগ হয়।</p>}
            <div className="ml-auto max-w-xs">
              <Totals rows={[
                { label: 'পণ্যের দাম', value: p.subtotal },
                ...(p.discount ? [{ label: 'ছাড়', value: p.discount, negative: true }] : []),
                ...(p.otherCost ? [{ label: 'গাড়িভাড়া / অন্যান্য', value: p.otherCost }] : []),
                { label: 'মোট', value: p.total, strong: true },
                ...(showBal && p.status === 'received' ? [{ label: 'দেওয়া হয়েছে', value: p.paid, tone: 'green' as const }, { label: 'বাকি', value: p.due, tone: (p.due ?? 0) > 0 ? 'red' as const : undefined }] : []),
              ]} />
            </div>
            {showBal && !!p.payments?.length && (
              <div>
                <h4 className="mb-2 text-sm font-semibold">পরিশোধ</h4>
                <div className="divide-y rounded-lg border">
                  {p.payments.map((x) => (
                    <div key={x.id} className={cn('flex items-center gap-3 px-3 py-2 text-sm', x.voidedAt && 'opacity-50')}>
                      <Code>{x.code}</Code><span>{date(x.date)}</span><Muted>{x.method ?? ''}</Muted>
                      {x.voidedAt && <Badge tone="red">বাতিল</Badge>}
                      <span className={cn('num ml-auto font-medium', x.voidedAt && 'line-through')}>{money(x.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Sheet>
      {p && <PaymentDialog open={pay} onOpenChange={setPay} supplierId={p.supplier.id} purchase={{ id: p.id, code: p.code, due: p.due ?? 0 }} />}
    </>
  );
}
