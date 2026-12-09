import { useEffect, useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Ban, CheckCircle2, Package, Plus, Printer, Send, ShoppingBag, Tag, Truck, XCircle } from 'lucide-react';
import { get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useCourierOptions, useLookups, useWarehouses } from '@/lib/queries';
import type { Order, OrderStatus } from '@/lib/types';
import { cn, date, money } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Badge, Button } from '@/components/ui/core';
import { Dialog, LineTabs, Select } from '@/components/ui/overlay';
import { DataTable, EmptyState, FilterSelect, TableToolbar, fetchAllPages, useListState, useServerList, type Column } from '@/components/data-table';
import { Field } from '@/components/form';
import { Code, Muted } from '@/components/common';
import { OrderStatusBadge, ORDER_STATUS } from '@/components/sales';
import { DateRange } from '../stock/Stock';
import { EDITABLE, OrderSheet, openPrint } from './OrderSheet';
import { ORDER_INVALIDATE, Warn } from './dialogs';
import { BulkSendDialog, SyncButton, prettyStatus, useApiCouriers } from './courier';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { SA } from '@/i18n/sales';
import { OR } from '@/i18n/orders';
import { CR } from '@/i18n/courier';

type Counts = Partial<Record<OrderStatus, number>> & { returnPending: number; courierAlert?: number };
type BulkResult = { done: number; failed: number; results: { id: number; code?: string; ok: boolean; error?: string }[] };

/** Tab → API filter */
const TABS: Record<string, Record<string, string>> = {
  active: { status: 'pending,confirmed,packed,shipped' },
  pending: { status: 'pending' }, confirmed: { status: 'confirmed' }, packed: { status: 'packed' }, shipped: { status: 'shipped' },
  delivered: { status: 'delivered,partial' }, returned: { status: 'returned' }, cancelled: { status: 'cancelled' },
  receive: { returnPending: '1' }, attention: { courierAlert: '1' }, all: {},
};

export default function Orders() {
  const [sp, setSp] = useSearchParams();
  const openId = sp.get('open');
  const tabParam = sp.get('tab') ?? sp.get('status'); // dashboard থেকে ?status= দিয়েও আসে
  const tab = tabParam && TABS[tabParam] ? tabParam : 'active';
  const { can } = useAuth();
  const process = can('orders.process');
  const state = useListState({ defaultSort: 'date:desc', filterKeys: ['courierId', 'sourceId', 'warehouseId', 'from', 'to'] });
  const extra = { channel: 'online', ...TABS[tab] };
  const { data, isLoading, isFetching, error } = useServerList<Order>('/orders', state, extra);
  const counts = useQuery({ queryKey: ['/orders', 'counts', 'online'], queryFn: () => get<Counts>('/orders/counts', { channel: 'online' }) });
  const wh = useWarehouses({ onlyMine: true });
  const couriers = useCourierOptions();
  const sources = useLookups('order_source');
  const [shipIds, setShipIds] = useState<number[] | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  const apiCouriers = useApiCouriers();
  const canCourier = can('orders.courier') && apiCouriers.list.length > 0;
  const [sendIds, setSendIds] = useState<{ ids: number[]; clear: () => void } | null>(null);

  const setParam = (patch: Record<string, string | null>) => setSp((p) => {
    const n = new URLSearchParams(p);
    for (const [k, v] of Object.entries(patch)) if (v) n.set(k, v); else n.delete(k);
    return n;
  }, { replace: true });
  const open = (id: number | null) => setParam({ open: id ? String(id) : null });

  const bulk = useAction((b: { ids: number[]; action: 'confirm' | 'pack' | 'ship'; courierId?: number }) => post<BulkResult>('/orders/bulk', b), {
    invalidate: ORDER_INVALIDATE,
    onSuccess: (r) => {
      if (r.done) toast.success(t(OR.bulkDone(r.done)));
      if (r.failed) setResult(r);
      setShipIds(null);
    },
  });

  const c = counts.data;
  const cnt = (...k: OrderStatus[]) => (c ? k.reduce((s, x) => s + (c[x] ?? 0), 0) : undefined);
  const all = c ? Object.entries(c).filter(([k]) => !['returnPending', 'completed', 'courierAlert'].includes(k)).reduce((s, [, v]) => s + (v ?? 0), 0) : undefined;
  const tabs = [
    { value: 'active', label: t(OR.tabActive), count: cnt('pending', 'confirmed', 'packed', 'shipped') },
    { value: 'pending', label: t(SA.stPending), count: cnt('pending') },
    { value: 'confirmed', label: t(SA.stConfirmed), count: cnt('confirmed') },
    { value: 'packed', label: t(SA.stPacked), count: cnt('packed') },
    { value: 'shipped', label: t(SA.stShipped), count: cnt('shipped') },
    { value: 'delivered', label: t(OR.tabDelivered), count: cnt('delivered', 'partial') },
    { value: 'returned', label: t(SA.stReturned), count: cnt('returned') },
    { value: 'cancelled', label: t(SA.stCancelled), count: cnt('cancelled') },
    { value: 'receive', label: t(OR.tabToReceive), count: c?.returnPending },
    ...((c?.courierAlert ?? 0) > 0 || tab === 'attention' ? [{ value: 'attention', label: <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400"><AlertTriangle className="size-4" />{t(CR.alertTab)}</span>, count: c?.courierAlert }] : []),
    { value: 'all', label: t(OR.tabAll), count: all },
  ];

  const columns: Column<Order>[] = [
    { id: 'code', header: t(C.number), sortKey: 'code', fixed: true, cell: (o) => <Code>{o.code}</Code>, csv: (o) => o.code },
    { id: 'date', header: t(C.date), sortKey: 'date', cell: (o) => <span className="num whitespace-nowrap">{date(o.date)}</span>, csv: (o) => o.date },
    {
      id: 'customer', header: t(OR.customer), sortKey: 'customer', fixed: true,
      cell: (o) => (
        <div className="min-w-36">
          <div className="flex items-center gap-1.5 font-medium">{o.customerName ?? o.customer?.name ?? '—'}{o.customer?.blacklisted && <Badge tone="red" title={t(SA.blacklisted)}><Ban /></Badge>}</div>
          <Muted className="num">{o.customerPhone}{o.district ? ` · ${o.district}` : ''}</Muted>
        </div>
      ),
      csv: (o) => o.customerName, csvHeader: 'Customer',
    },
    { id: 'phone', header: t(C.phone), defaultHidden: true, cell: (o) => <span className="num">{o.customerPhone ?? '—'}</span>, csv: (o) => o.customerPhone, csvHeader: 'Phone' },
    { id: 'address', header: t(C.address), defaultHidden: true, cell: (o) => <span className="line-clamp-2 max-w-60 text-muted-foreground">{o.address ?? '—'}</span>, csv: (o) => [o.address, o.district].filter(Boolean).join(', '), csvHeader: 'Address' },
    { id: 'items', header: t(OR.items), align: 'right', cell: (o) => t(OR.itemsN(o.itemCount ?? 0)), csv: (o) => o.itemCount, csvHeader: 'Items' },
    { id: 'total', header: t(C.total), sortKey: 'total', align: 'right', cell: (o) => <span className={cn('font-medium', o.status === 'cancelled' && 'text-muted-foreground line-through')}>{money(o.total)}</span>, csv: (o) => o.total, csvHeader: 'Total' },
    { id: 'cod', header: t(OR.codPaid), align: 'right', cell: (o) => <CodCell o={o} />, csv: (o) => codValue(o), csvHeader: 'COD' },
    { id: 'paid', header: t(SA.paid), align: 'right', defaultHidden: true, cell: (o) => money(o.paid), csv: (o) => o.paid, csvHeader: 'Paid' },
    {
      id: 'status', header: t(C.status), sortKey: 'status',
      cell: (o) => (
        <div className="flex flex-col items-start gap-1">
          <OrderStatusBadge status={o.status} />
          {['returned', 'partial'].includes(o.status) && !o.returnReceivedAt && <Badge tone="amber">{t(OR.returnPendingBadge)}</Badge>}
          {o.courierAlert && <Badge tone="red" title={o.courierAlert}><AlertTriangle />{t(CR.alertBadge)}</Badge>}
        </div>
      ),
      csv: (o) => (ORDER_STATUS[o.status] ? t(ORDER_STATUS[o.status].label) : o.status), csvHeader: 'Status',
    },
    {
      id: 'courier', header: t(OR.courier), csv: (o) => o.courier?.name, csvHeader: 'Courier',
      cell: (o) => o.courier ? (
        <div className="max-w-44">
          <div className="whitespace-nowrap">{o.courier.name}</div>
          {o.trackingCode && <Muted className="num block">{o.trackingCode}</Muted>}
          {o.courierStatus && o.status === 'shipped' && <span className="block truncate text-[11px] text-sky-700 dark:text-sky-400" title={[prettyStatus(o.courierStatus), o.courierMessage].filter(Boolean).join(' — ')}>{prettyStatus(o.courierStatus)}</span>}
        </div>
      ) : <Muted>—</Muted>,
    },
    { id: 'courierStatus', header: t(CR.courierStatus), defaultHidden: true, cell: (o) => o.courierStatus ? <span className="text-[13px]">{prettyStatus(o.courierStatus)}{o.courierMessage && <Muted className="block">{o.courierMessage}</Muted>}</span> : <Muted>—</Muted>, csv: (o) => o.courierStatus, csvHeader: 'Courier status' },
    { id: 'tracking', header: t(OR.tracking), defaultHidden: true, cell: (o) => <span className="num">{o.trackingCode ?? '—'}</span>, csv: (o) => o.trackingCode, csvHeader: 'Tracking' },
    { id: 'source', header: t(OR.source), cell: (o) => o.source?.label ?? <Muted>—</Muted>, csv: (o) => o.source?.label, csvHeader: 'Source' },
    { id: 'warehouse', header: t(C.warehouse), defaultHidden: true, cell: (o) => o.warehouse.name, csv: (o) => o.warehouse.name, csvHeader: 'Warehouse' },
    { id: 'by', header: t(OR.createdBy), defaultHidden: true, cell: (o) => <Muted>{o.createdBy ?? '—'}</Muted>, csv: (o) => o.createdBy, csvHeader: 'Taken by' },
  ];

  const filtered = state.q || state.activeFilters;
  return (
    <>
      <PageHeader title={t(OR.title)} description={t(OR.subtitle)}
        actions={<>
          {canCourier && ['active', 'shipped', 'attention'].includes(tab) && <SyncButton />}
          <Can perm="orders.create"><Button asChild><Link to="/orders/new"><Plus />{t(OR.newOrder)}</Link></Button></Can>
        </>} />
      <div className="mb-4"><LineTabs value={tab} onChange={(v) => setParam({ tab: v === 'active' ? null : v, page: null })} items={tabs} /></div>
      <DataTable key={tab} columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(o) => o.id} onRowClick={(o) => open(o.id)} storageKey="orders" selectable
        rowClassName={(o) => (o.status === 'cancelled' ? 'opacity-60' : undefined)}
        empty={filtered ? undefined : <EmptyState icon={<ShoppingBag className="size-5" />} title={t(OR.emptyTitle)} description={t(OR.emptyHint)}
          action={tab === 'active' || tab === 'pending' || tab === 'all' ? <Can perm="orders.create"><Button asChild size="sm"><Link to="/orders/new"><Plus />{t(OR.newOrder)}</Link></Button></Can> : undefined} />}
        exportCsv={{ filename: `orders-${tab}.csv`, fetchAll: () => fetchAllPages<Order>('/orders', { ...state.params, ...extra }) }}
        bulkActions={(sel, clear) => {
          const ids = sel.map((o) => o.id);
          const run = (action: 'confirm' | 'pack') => bulk.mutate({ ids, action }, { onSuccess: clear });
          const sendable = sel.filter((o) => EDITABLE.includes(o.status) && !o.consignmentId);
          return <>
            {canCourier && sendable.length > 0 && <Button size="sm" onClick={() => setSendIds({ ids: sendable.map((o) => o.id), clear })}><Send />{t(CR.bulkSend)}</Button>}
            {process && sel.some((o) => o.status === 'pending') && <Button size="sm" variant="outline" onClick={() => run('confirm')} loading={bulk.isPending && bulk.variables?.action === 'confirm'}><CheckCircle2 />{t(OR.bulkConfirm)}</Button>}
            {process && sel.some((o) => o.status === 'confirmed') && <Button size="sm" variant="outline" onClick={() => run('pack')} loading={bulk.isPending && bulk.variables?.action === 'pack'}><Package />{t(OR.bulkPack)}</Button>}
            {process && sel.some((o) => EDITABLE.includes(o.status)) && <Button size="sm" variant="outline" onClick={() => setShipIds(ids)}><Truck />{t(OR.bulkShip)}</Button>}
            <Button size="sm" variant="outline" onClick={() => openPrint(ids, 'invoice')}><Printer />{t(OR.printInvoices)}</Button>
            <Button size="sm" variant="outline" onClick={() => openPrint(ids, 'label')}><Tag />{t(OR.printLabels)}</Button>
          </>;
        }}
        toolbar={<TableToolbar state={state} searchPlaceholder={t(OR.searchPh)} filters={<>
          {couriers.list.length > 0 && <FilterSelect state={state} name="courierId" placeholder={t(OR.allCouriers)} options={couriers.options} />}
          {sources.list.length > 0 && <FilterSelect state={state} name="sourceId" placeholder={t(OR.allSources)} options={sources.options} />}
          {wh.list.length > 1 && <FilterSelect state={state} name="warehouseId" placeholder={t(C.allWarehouses)} options={wh.options} />}
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
        </>} />} />
      <OrderSheet id={openId ? Number(openId) : null} onClose={() => open(null)} />
      <BulkSendDialog ids={sendIds?.ids ?? null} onClose={(sent) => { if (sent) sendIds?.clear(); setSendIds(null); }} />
      <BulkShipDialog ids={shipIds} onClose={() => setShipIds(null)} loading={bulk.isPending} onSubmit={(courierId) => shipIds && bulk.mutate({ ids: shipIds, action: 'ship', courierId })} />
      <Dialog open={!!result} onOpenChange={(v) => !v && setResult(null)} title={t(OR.bulkFailedTitle(result?.failed ?? 0))} description={t(OR.bulkFailedDesc)}
        footer={<Button onClick={() => setResult(null)}>{t(OR.ok)}</Button>}>
        <ul className="divide-y rounded-lg border">
          {result?.results.filter((r) => !r.ok).map((r) => (
            <li key={r.id} className="flex items-start gap-3 px-3 py-2 text-sm">
              <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
              <button type="button" className="shrink-0" onClick={() => { setResult(null); open(r.id); }}><Code>{r.code ?? `#${r.id}`}</Code></button>
              <span className="min-w-0 text-muted-foreground">{r.error}</span>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  );
}

function codValue(o: Order) {
  if (o.status === 'shipped') return o.codAmount;
  if (o.status === 'delivered' || o.status === 'partial') return o.codCollected;
  if (EDITABLE.includes(o.status)) return Math.max(0, o.total - o.paid);
  return null;
}

function CodCell({ o }: { o: Order }) {
  if (o.status === 'cancelled' || o.status === 'returned') return o.paid ? <Muted>{t(OR.advanceX(money(o.paid)))}</Muted> : <Muted>—</Muted>;
  if (o.status === 'delivered' || o.status === 'partial') return <span className="whitespace-nowrap text-emerald-700 dark:text-emerald-400">{t(OR.collectedX(money(o.codCollected)))}</span>;
  const cod = o.status === 'shipped' ? o.codAmount ?? 0 : Math.max(0, o.total - o.paid);
  return (
    <div className="whitespace-nowrap">
      {cod > 0 ? <div className="font-medium">{t(OR.codX(money(cod)))}</div> : <Badge tone="green">{t(OR.fullyPaid)}</Badge>}
      {o.paid > 0 && <Muted>{t(OR.advanceX(money(o.paid)))}</Muted>}
    </div>
  );
}

function BulkShipDialog({ ids, onClose, onSubmit, loading }: { ids: number[] | null; onClose: () => void; onSubmit: (courierId: number) => void; loading: boolean }) {
  const couriers = useCourierOptions();
  const [courierId, setCourierId] = useState('');
  const fid = useId();
  useEffect(() => {
    if (ids) setCourierId(String((couriers.list.find((c) => c.isDefault) ?? couriers.list[0])?.id ?? ''));
  }, [ids, couriers.list]);
  return (
    <Dialog open={!!ids} onOpenChange={(v) => !v && onClose()} title={t(OR.bulkShipTitle(ids?.length ?? 0))} description={t(OR.bulkShipDesc)} size="sm"
      footer={<><Button variant="outline" onClick={onClose}>{t(C.cancel)}</Button><Button onClick={() => courierId && onSubmit(Number(courierId))} loading={loading} disabled={!courierId}><Truck />{t(OR.shipBtn)}</Button></>}>
      {!couriers.isLoading && !couriers.list.length ? <Warn>{t(OR.noCourier)}</Warn> : (
        <Field label={t(OR.courier)} htmlFor={fid} required><Select id={fid} value={courierId} onChange={setCourierId} options={couriers.options} /></Field>
      )}
    </Dialog>
  );
}
