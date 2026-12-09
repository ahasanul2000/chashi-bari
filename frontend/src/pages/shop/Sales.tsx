import { Link, useSearchParams } from 'react-router-dom';
import { Store } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useWarehouses } from '@/lib/queries';
import type { Order } from '@/lib/types';
import { cn, date, money } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Badge, Button } from '@/components/ui/core';
import { DataTable, FilterSelect, TableToolbar, fetchAllPages, useListState, useServerList, type Column } from '@/components/data-table';
import { Code, Muted } from '@/components/common';
import { ChannelBadge, OrderStatusBadge } from '@/components/sales';
import { DateRange } from '../stock/Stock';
import { SaleSheet } from './shared';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { SA } from '@/i18n/sales';
import { SH } from '@/i18n/shop';

export default function Sales() {
  const [sp, setSp] = useSearchParams();
  const openId = sp.get('open');
  const { canAny } = useAuth();
  const state = useListState({ defaultSort: 'date:desc', filterKeys: ['channel', 'status', 'warehouseId', 'from', 'to'] });
  const channel = state.filters.channel || 'pos,wholesale';
  const { data, isLoading, isFetching, error } = useServerList<Order>('/orders', state, { channel });
  const wh = useWarehouses({ onlyMine: true });
  const open = (id: number | null) => setSp((p) => { const n = new URLSearchParams(p); if (id) n.set('open', String(id)); else n.delete('open'); return n; }, { replace: true });

  const columns: Column<Order>[] = [
    { id: 'code', header: t(C.number), sortKey: 'code', fixed: true, cell: (o) => <Code>{o.code}</Code>, csv: (o) => o.code },
    { id: 'date', header: t(C.date), sortKey: 'date', cell: (o) => <span className="whitespace-nowrap">{date(o.date)}</span>, csv: (o) => o.date },
    { id: 'channel', header: t(SH.channel), cell: (o) => <ChannelBadge channel={o.channel} />, csv: (o) => o.channel },
    {
      id: 'customer', header: t(SH.customer), sortKey: 'customer', fixed: true, csv: (o) => o.customer?.name ?? o.customerName ?? '',
      cell: (o) => o.customer ? <div><div className="font-medium">{o.customer.name}</div>{o.customerPhone && <Muted className="num">{o.customerPhone}</Muted>}</div>
        : <Muted>{o.customerName ?? t(SA.walkIn)}</Muted>,
    },
    { id: 'warehouse', header: t(C.warehouse), defaultHidden: true, cell: (o) => o.warehouse.name, csv: (o) => o.warehouse.name },
    { id: 'items', header: t(C.products), align: 'right', cell: (o) => <Muted>{t(SH.itemsCount(o.itemCount ?? 0))}</Muted>, csv: (o) => o.itemCount },
    { id: 'total', header: t(C.total), sortKey: 'total', align: 'right', cell: (o) => <span className={cn('font-medium', o.status === 'cancelled' && 'text-muted-foreground line-through')}>{money(o.total)}</span>, csv: (o) => o.total },
    { id: 'paid', header: t(SA.paid), align: 'right', cell: (o) => money(o.paid), csv: (o) => o.paid },
    {
      id: 'due', header: t(SA.due), align: 'right', csv: (o) => o.due,
      cell: (o) => o.status === 'cancelled' ? <Muted>—</Muted> : o.due > 0 ? <span className="font-medium text-destructive">{money(o.due)}</span> : <Badge tone="green">{t(C.paid)}</Badge>,
    },
    { id: 'status', header: t(C.status), sortKey: 'status', cell: (o) => <OrderStatusBadge status={o.status} />, csv: (o) => o.status },
    { id: 'by', header: t(SH.cashier), cell: (o) => <Muted>{o.createdBy ?? '—'}</Muted>, csv: (o) => o.createdBy },
  ];

  return (
    <>
      <PageHeader title={t(SH.salesTitle)} description={t(SH.salesSubtitle)}
        actions={canAny('pos.sell', 'wholesale.sell') && <Button asChild><Link to="/pos"><Store />{t(SH.openPos)}</Link></Button>} />
      <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(o) => o.id} onRowClick={(o) => open(o.id)} storageKey="sales"
        rowClassName={(o) => (o.status === 'cancelled' ? 'opacity-60' : undefined)}
        exportCsv={{ filename: 'sales.csv', fetchAll: () => fetchAllPages<Order>('/orders', { ...state.params, channel }) }}
        toolbar={<TableToolbar state={state} searchPlaceholder={t(SH.salesSearchPh)} filters={<>
          <FilterSelect state={state} name="channel" placeholder={t(SH.allChannels)} options={[{ value: 'pos', label: t(SA.chPos) }, { value: 'wholesale', label: t(SA.chWholesale) }]} />
          <FilterSelect state={state} name="status" placeholder={t(C.allStatus)} options={[{ value: 'completed', label: t(SA.stCompleted) }, { value: 'cancelled', label: t(SA.stCancelled) }]} />
          {wh.list.length > 1 && <FilterSelect state={state} name="warehouseId" placeholder={t(C.allWarehouses)} options={wh.options} />}
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
        </>} />} />
      <SaleSheet id={openId ? Number(openId) : null} onClose={() => open(null)} />
    </>
  );
}
