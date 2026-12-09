import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCheck, Plus, XCircle } from 'lucide-react';
import { get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useWarehouses } from '@/lib/queries';
import type { Transfer } from '@/lib/types';
import { date, dateTime, money, qty, today } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Button, Skeleton } from '@/components/ui/core';
import { Sheet, useConfirm } from '@/components/ui/overlay';
import { DataTable, FilterSelect, TableToolbar, useListState, useServerList, type Column } from '@/components/data-table';
import { Code, DocStatus, InfoList, Muted } from '@/components/common';
import { DateRange } from './Stock';

export default function Transfers() {
  const [sp, setSp] = useSearchParams();
  const openId = sp.get('open');
  const state = useListState({ defaultSort: 'date:desc', filterKeys: ['status', 'warehouseId', 'from', 'to'] });
  const { data, isLoading, isFetching, error } = useServerList<Transfer>('/transfers', state);
  const wh = useWarehouses({ onlyMine: true });
  const open = (id: number | null) => setSp((p) => { const n = new URLSearchParams(p); if (id) n.set('open', String(id)); else n.delete('open'); return n; }, { replace: true });

  const columns: Column<Transfer>[] = [
    { id: 'code', header: 'নম্বর', sortKey: 'code', fixed: true, cell: (t) => <Code>{t.code}</Code> },
    { id: 'date', header: 'তারিখ', sortKey: 'date', cell: (t) => date(t.date) },
    {
      id: 'route', header: 'কোথা থেকে → কোথায়', fixed: true,
      cell: (t) => <span className="inline-flex items-center gap-2 whitespace-nowrap">{t.fromWarehouse.name}<ArrowRight className="size-3.5 text-muted-foreground" />{t.toWarehouse.name}</span>,
    },
    { id: 'items', header: 'পণ্য', align: 'right', cell: (t) => `${t.itemCount ?? 0}টা` },
    { id: 'status', header: 'অবস্থা', sortKey: 'status', cell: (t) => <DocStatus status={t.status} /> },
    { id: 'by', header: 'কে পাঠাল', cell: (t) => <Muted>{t.createdBy ?? '—'}</Muted> },
    { id: 'note', header: 'নোট', defaultHidden: true, cell: (t) => <span className="line-clamp-1 max-w-56 text-muted-foreground">{t.note ?? '—'}</span> },
  ];

  return (
    <>
      <PageHeader title="গুদাম বদল" description="এক গুদাম থেকে অন্য গুদামে মাল পাঠানো ও গ্রহণ"
        actions={<Can perm="transfers.create"><Button asChild><Link to="/transfers/new"><Plus />নতুন transfer</Link></Button></Can>} />
      <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(t) => t.id} onRowClick={(t) => open(t.id)} storageKey="transfers"
        toolbar={<TableToolbar state={state} searchPlaceholder="Transfer নম্বর…" filters={<>
          <FilterSelect state={state} name="status" placeholder="সব অবস্থা" options={[{ value: 'in_transit', label: 'পথে আছে' }, { value: 'received', label: 'গ্রহণ হয়েছে' }, { value: 'cancelled', label: 'বাতিল' }]} />
          {wh.list.length > 1 && <FilterSelect state={state} name="warehouseId" placeholder="সব গুদাম" options={wh.options} />}
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
        </>} />} />
      <TransferSheet id={openId ? Number(openId) : null} onClose={() => open(null)} />
    </>
  );
}

function TransferSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can, me } = useAuth();
  const confirm = useConfirm();
  const { data: t, isLoading } = useQuery({ queryKey: ['/transfers', id], queryFn: () => get<Transfer>(`/transfers/${id}`), enabled: !!id });
  const inv = ['/transfers', '/stock', '/products', '/dashboard'];
  const receive = useAction(() => post(`/transfers/${id}/receive`, { date: today() }), { invalidate: inv, success: 'মাল গ্রহণ করা হয়েছে, stock যোগ হয়েছে' });
  const cancel = useAction((reason: string) => post(`/transfers/${id}/cancel`, { reason }), { invalidate: inv, success: 'Transfer বাতিল, মাল আগের গুদামে ফেরত' });
  const showCost = can('products.cost');
  const canAt = (whId: number) => !me?.warehouseIds || me.warehouseIds.includes(whId);
  const total = (t?.items ?? []).reduce((s, i) => s + i.quantity * (i.unitCost ?? 0), 0);

  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()} title={t ? `Transfer ${t.code}` : 'Transfer'} description={t && <DocStatus status={t.status} />}
      footer={t?.status === 'in_transit' && <>
        {can('transfers.cancel') && <Button variant="outline" className="text-destructive" loading={cancel.isPending} onClick={async () => {
          const r = await confirm({ title: 'Transfer বাতিল করবেন?', description: 'মাল আবার আগের গুদামের stock-এ ফেরত যাবে।', tone: 'danger', confirmText: 'বাতিল করুন', reason: { label: 'বাতিলের কারণ' } });
          if (r) cancel.mutate(r.reason);
        }}><XCircle />বাতিল</Button>}
        {can('transfers.receive') && canAt(t.toWarehouse.id) && <Button loading={receive.isPending} onClick={async () => {
          if (await confirm({ title: 'মাল বুঝে পেয়েছেন?', description: `${t.toWarehouse.name}-এর stock-এ যোগ হবে।`, confirmText: 'হ্যাঁ, গ্রহণ করুন' })) receive.mutate();
        }}><CheckCheck />গ্রহণ করুন</Button>}
      </>}>
      {isLoading || !t ? <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-40" /></div> : (
        <div className="space-y-6">
          <InfoList items={[
            { label: 'কোথা থেকে', value: t.fromWarehouse.name }, { label: 'কোথায়', value: t.toWarehouse.name },
            { label: 'তারিখ', value: date(t.date) }, { label: 'পাঠিয়েছেন', value: <>{t.createdBy ?? '—'} <Muted>{dateTime(t.createdAt)}</Muted></> },
            ...(t.receivedAt ? [{ label: 'গ্রহণ করেছেন', value: <>{t.receivedBy ?? '—'} <Muted>{dateTime(t.receivedAt)}</Muted></> }] : []),
            ...(t.note ? [{ label: 'নোট', value: t.note, full: true }] : []),
          ]} />
          <div className="overflow-hidden rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-[13px] text-muted-foreground"><tr><th className="px-3 py-2 text-left font-medium">পণ্য</th><th className="px-3 py-2 text-right font-medium">পরিমাণ</th>{showCost && <th className="px-3 py-2 text-right font-medium">মূল্য</th>}</tr></thead>
              <tbody>
                {t.items?.map((i) => (
                  <tr key={i.id} className="border-t">
                    <td className="px-3 py-2"><div className="font-medium">{i.variant.productName}{i.variant.name && <span className="text-muted-foreground"> — {i.variant.name}</span>}</div><Muted className="num">{i.variant.sku}</Muted></td>
                    <td className="num px-3 py-2 text-right font-medium">{qty(i.quantity)}</td>
                    {showCost && <td className="num px-3 py-2 text-right">{money(i.quantity * (i.unitCost ?? 0))}</td>}
                  </tr>
                ))}
              </tbody>
              {showCost && <tfoot><tr className="border-t bg-muted/40 font-semibold"><td className="px-3 py-2" colSpan={2}>মোট</td><td className="num px-3 py-2 text-right">{money(total)}</td></tr></tfoot>}
            </table>
          </div>
        </div>
      )}
    </Sheet>
  );
}
