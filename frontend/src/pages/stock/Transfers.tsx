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
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { S } from '@/i18n/stock';

export default function Transfers() {
  const [sp, setSp] = useSearchParams();
  const openId = sp.get('open');
  const state = useListState({ defaultSort: 'date:desc', filterKeys: ['status', 'warehouseId', 'from', 'to'] });
  const { data, isLoading, isFetching, error } = useServerList<Transfer>('/transfers', state);
  const wh = useWarehouses({ onlyMine: true });
  const open = (id: number | null) => setSp((p) => { const n = new URLSearchParams(p); if (id) n.set('open', String(id)); else n.delete('open'); return n; }, { replace: true });

  const columns: Column<Transfer>[] = [
    { id: 'code', header: t(C.number), sortKey: 'code', fixed: true, cell: (x) => <Code>{x.code}</Code> },
    { id: 'date', header: t(C.date), sortKey: 'date', cell: (x) => date(x.date) },
    {
      id: 'route', header: t(S.route), fixed: true,
      cell: (x) => <span className="inline-flex items-center gap-2 whitespace-nowrap">{x.fromWarehouse.name}<ArrowRight className="size-3.5 text-muted-foreground" />{x.toWarehouse.name}</span>,
    },
    { id: 'items', header: t(C.products), align: 'right', cell: (x) => t(S.itemsCount(x.itemCount ?? 0)) },
    { id: 'status', header: t(C.status), sortKey: 'status', cell: (x) => <DocStatus status={x.status} /> },
    { id: 'by', header: t(S.sentBy), cell: (x) => <Muted>{x.createdBy ?? '—'}</Muted> },
    { id: 'note', header: t(C.note), defaultHidden: true, cell: (x) => <span className="line-clamp-1 max-w-56 text-muted-foreground">{x.note ?? '—'}</span> },
  ];

  return (
    <>
      <PageHeader title={t(S.transfersTitle)} description={t(S.transfersDesc)}
        actions={<Can perm="transfers.create"><Button asChild><Link to="/transfers/new"><Plus />{t(S.newTransfer)}</Link></Button></Can>} />
      <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(x) => x.id} onRowClick={(x) => open(x.id)} storageKey="transfers"
        toolbar={<TableToolbar state={state} searchPlaceholder={t(S.transferSearch)} filters={<>
          <FilterSelect state={state} name="status" placeholder={t(C.allStatus)} options={[{ value: 'in_transit', label: t(C.inTransit) }, { value: 'received', label: t(C.received) }, { value: 'cancelled', label: t(C.cancelled) }]} />
          {wh.list.length > 1 && <FilterSelect state={state} name="warehouseId" placeholder={t(C.allWarehouses)} options={wh.options} />}
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
        </>} />} />
      <TransferSheet id={openId ? Number(openId) : null} onClose={() => open(null)} />
    </>
  );
}

function TransferSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can, me } = useAuth();
  const confirm = useConfirm();
  const { data: tr, isLoading } = useQuery({ queryKey: ['/transfers', id], queryFn: () => get<Transfer>(`/transfers/${id}`), enabled: !!id });
  const inv = ['/transfers', '/stock', '/products', '/dashboard'];
  const receive = useAction(() => post(`/transfers/${id}/receive`, { date: today() }), { invalidate: inv, success: () => t(S.receivedOk) });
  const cancel = useAction((reason: string) => post(`/transfers/${id}/cancel`, { reason }), { invalidate: inv, success: () => t(S.cancelledOk) });
  const showCost = can('products.cost');
  const canAt = (whId: number) => !me?.warehouseIds || me.warehouseIds.includes(whId);
  const total = (tr?.items ?? []).reduce((s, i) => s + i.quantity * (i.unitCost ?? 0), 0);

  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()} title={tr ? t(S.transferX(tr.code)) : t(S.transferWord)} description={tr && <DocStatus status={tr.status} />}
      footer={tr?.status === 'in_transit' && <>
        {can('transfers.cancel') && <Button variant="outline" className="text-destructive" loading={cancel.isPending} onClick={async () => {
          const r = await confirm({ title: t(S.cancelTitle), description: t(S.cancelDesc), tone: 'danger', confirmText: t(S.cancelConfirm), reason: { label: t(C.cancelReason) } });
          if (r) cancel.mutate(r.reason);
        }}><XCircle />{t(C.cancel)}</Button>}
        {can('transfers.receive') && canAt(tr.toWarehouse.id) && <Button loading={receive.isPending} onClick={async () => {
          if (await confirm({ title: t(S.receiveTitle), description: t(S.receiveDesc(tr.toWarehouse.name)), confirmText: t(S.receiveConfirm) })) receive.mutate();
        }}><CheckCheck />{t(S.receive)}</Button>}
      </>}>
      {isLoading || !tr ? <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-40" /></div> : (
        <div className="space-y-6">
          <InfoList items={[
            { label: t(S.from), value: tr.fromWarehouse.name }, { label: t(S.to), value: tr.toWarehouse.name },
            { label: t(C.date), value: date(tr.date) }, { label: t(S.sent), value: <>{tr.createdBy ?? '—'} <Muted>{dateTime(tr.createdAt)}</Muted></> },
            ...(tr.receivedAt ? [{ label: t(S.receivedBy), value: <>{tr.receivedBy ?? '—'} <Muted>{dateTime(tr.receivedAt)}</Muted></> }] : []),
            ...(tr.note ? [{ label: t(C.note), value: tr.note, full: true }] : []),
          ]} />
          <div className="overflow-hidden rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-[13px] text-muted-foreground"><tr><th className="px-3 py-2 text-left font-medium">{t(C.product)}</th><th className="px-3 py-2 text-right font-medium">{t(C.quantity)}</th>{showCost && <th className="px-3 py-2 text-right font-medium">{t(S.value)}</th>}</tr></thead>
              <tbody>
                {tr.items?.map((i) => (
                  <tr key={i.id} className="border-t">
                    <td className="px-3 py-2"><div className="font-medium">{i.variant.productName}{i.variant.name && <span className="text-muted-foreground"> — {i.variant.name}</span>}</div><Muted className="num">{i.variant.sku}</Muted></td>
                    <td className="num px-3 py-2 text-right font-medium">{qty(i.quantity)}</td>
                    {showCost && <td className="num px-3 py-2 text-right">{money(i.quantity * (i.unitCost ?? 0))}</td>}
                  </tr>
                ))}
              </tbody>
              {showCost && <tfoot><tr className="border-t bg-muted/40 font-semibold"><td className="px-3 py-2" colSpan={2}>{t(C.total)}</td><td className="num px-3 py-2 text-right">{money(total)}</td></tr></tfoot>}
            </table>
          </div>
        </div>
      )}
    </Sheet>
  );
}
