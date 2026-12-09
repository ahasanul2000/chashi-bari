import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, History, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useLookups, useWarehouses } from '@/lib/queries';
import type { Movement, StockRow } from '@/lib/types';
import { cn, date, dateTime, money, qty } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Badge, Button, Input } from '@/components/ui/core';
import { LineTabs } from '@/components/ui/overlay';
import { DataTable, FilterSelect, TableToolbar, fetchAllPages, useListState, useServerList, type Column } from '@/components/data-table';
import { Code, MOVEMENT_LABEL, Muted, StockBadge } from '@/components/common';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { S } from '@/i18n/stock';

export default function Stock() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') ?? 'levels';
  return (
    <>
      <PageHeader title={t(S.title)} description={t(S.description)}
        actions={<>
          <Can perm="transfers.create"><Button variant="outline" asChild><Link to="/transfers/new"><ArrowLeftRight />{t(S.transfer)}</Link></Button></Can>
          <Can perm="stock.adjust"><Button asChild><Link to="/stock/adjust"><SlidersHorizontal />{t(S.adjustStock)}</Link></Button></Can>
        </>} />
      <div className="mb-5">
        <LineTabs value={tab} onChange={(v) => setSp(v === 'levels' ? {} : { tab: v })}
          items={[{ value: 'levels', label: t(S.tabLevels) }, { value: 'movements', label: t(S.tabMovements) }]} />
      </div>
      {tab === 'levels' ? <Levels /> : <Movements />}
    </>
  );
}

function Levels() {
  const { can } = useAuth();
  const showCost = can('products.cost');
  const state = useListState({ defaultSort: 'product:asc', pageSize: 50, filterKeys: ['warehouseId', 'categoryId', 'status'] });
  const { data, isLoading, isFetching, error } = useServerList<StockRow & { stockValue?: number }>('/stock/levels', state);
  const wh = useWarehouses({ onlyMine: true });
  const categories = useLookups('category');
  const perWarehouse = !state.filters.warehouseId && wh.list.length > 1;

  const columns: Column<StockRow>[] = [
    {
      id: 'product', header: t(C.product), sortKey: 'product', fixed: true, csv: (r) => `${r.productName}${r.variantName ? ' — ' + r.variantName : ''}`, csvHeader: t(C.product),
      cell: (r) => (
        <Link to={`/products/${r.productId}`} className="block min-w-48 hover:underline" onClick={(e) => e.stopPropagation()}>
          <span className="font-medium">{r.productName}</span>{r.variantName && <span className="text-muted-foreground"> — {r.variantName}</span>}
        </Link>
      ),
    },
    { id: 'sku', header: 'SKU', sortKey: 'sku', cell: (r) => <Code>{r.sku}</Code>, csv: (r) => r.sku },
    { id: 'category', header: t(C.category), defaultHidden: true, cell: (r) => r.category ?? <Muted>—</Muted>, csv: (r) => r.category },
    ...(perWarehouse ? wh.list.map((w): Column<StockRow> => ({
      id: `w${w.id}`, header: w.name, align: 'right',
      cell: (r) => { const v = r.byWarehouse[w.id] ?? 0; return <span className={cn(v === 0 && 'text-muted-foreground/60', v < 0 && 'text-destructive')}>{qty(v)}</span>; },
      csv: (r) => r.byWarehouse[w.id] ?? 0,
    })) : []),
    { id: 'onHand', header: t(S.total), sortKey: 'onHand', align: 'right', fixed: true, cell: (r) => <StockBadge status={r.status} onHand={r.onHand} unit={r.unit} />, csv: (r) => r.onHand },
    { id: 'reserved', header: t(S.reserved), align: 'right', defaultHidden: true, cell: (r) => qty(r.reserved), csv: (r) => r.reserved },
    { id: 'minStock', header: t(S.minimum), align: 'right', cell: (r) => <Muted>{qty(r.minStock)}</Muted>, csv: (r) => r.minStock },
    ...(showCost ? [
      { id: 'avgCost', header: t(S.avgCost), align: 'right' as const, cell: (r: StockRow) => money(r.avgCost), csv: (r: StockRow) => r.avgCost },
      { id: 'value', header: t(S.value), sortKey: 'value', align: 'right' as const, cell: (r: StockRow) => <span className="font-medium">{money(r.stockValue)}</span>, csv: (r: StockRow) => r.stockValue },
    ] : []),
    {
      id: 'actions', header: '', fixed: true, align: 'right',
      cell: (r) => <Button variant="ghost" size="icon-sm" asChild aria-label={t(S.viewLedger)}><Link to={`/stock?tab=movements&variantId=${r.id}&q=${encodeURIComponent(r.sku)}`}><History /></Link></Button>,
    },
  ];
  const total = showCost ? (data?.rows ?? []).reduce((s, r) => s + (r.stockValue ?? 0), 0) : null;

  return (
    <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
      getRowId={(r) => r.id} storageKey="stock-levels" dense
      exportCsv={{ filename: 'stock.csv', fetchAll: () => fetchAllPages<StockRow>('/stock/levels', state.params) }}
      toolbar={
        <TableToolbar state={state} searchPlaceholder={t(S.levelsSearch)} filters={<>
          {wh.list.length > 1 && <FilterSelect state={state} name="warehouseId" placeholder={t(C.allWarehouses)} options={wh.options} />}
          <FilterSelect state={state} name="categoryId" placeholder={t(C.allCategories)} options={categories.options} />
          <FilterSelect state={state} name="status" placeholder={t(C.allStatus)} options={[{ value: 'low', label: t(S.lowStock) }, { value: 'out', label: t(S.outOfStock) }]} />
        </>} />
      }
      footer={total != null && data && data.rows.length > 0 ? (
        <tfoot><tr className="border-t bg-muted/40 text-sm font-medium"><td colSpan={99} className="px-3 py-2 text-right"><span className="text-muted-foreground">{t(C.pageTotal)}</span> <span className="num ml-2">{money(total)}</span></td></tr></tfoot>
      ) : undefined}
    />
  );
}

function Movements() {
  const { can } = useAuth();
  const showCost = can('products.cost');
  const state = useListState({ defaultSort: 'date:desc', pageSize: 50, filterKeys: ['warehouseId', 'type', 'from', 'to', 'variantId'] });
  const { data, isLoading, isFetching, error } = useServerList<Movement>('/stock/movements', state);
  const wh = useWarehouses({ onlyMine: true });

  const refLink = (m: Movement) => {
    if (!m.refCode) return <Muted>—</Muted>;
    const to = m.refType === 'purchase' ? `/purchases?open=${m.refId}` : m.refType === 'transfer' ? `/transfers?open=${m.refId}` : null;
    return to ? <Link to={to} className="num text-xs font-medium text-primary hover:underline">{m.refCode}</Link> : <Code>{m.refCode}</Code>;
  };

  const columns: Column<Movement>[] = [
    { id: 'date', header: t(C.date), sortKey: 'date', fixed: true, cell: (m) => <span className="whitespace-nowrap">{date(m.date)}</span>, csv: (m) => m.date.slice(0, 10) },
    { id: 'type', header: t(S.type), cell: (m) => { const ml = MOVEMENT_LABEL[m.type]; return <Badge tone={ml?.tone}>{ml ? t(ml.label) : m.type}</Badge>; }, csv: (m) => (MOVEMENT_LABEL[m.type] ? t(MOVEMENT_LABEL[m.type].label) : m.type) },
    {
      id: 'product', header: t(C.product), fixed: true, csv: (m) => `${m.productName}${m.variantName ? ' — ' + m.variantName : ''}`,
      cell: (m) => <div className="min-w-44"><span className="font-medium">{m.productName}</span>{m.variantName && <span className="text-muted-foreground"> — {m.variantName}</span>}<div><Muted className="num">{m.sku}</Muted></div></div>,
    },
    { id: 'warehouse', header: t(C.warehouse), cell: (m) => m.warehouseName, csv: (m) => m.warehouseName },
    {
      id: 'qty', header: t(C.quantity), align: 'right', fixed: true, csv: (m) => m.quantity,
      cell: (m) => <span className={cn('font-semibold', m.quantity > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive')}>{m.quantity > 0 ? '+' : ''}{qty(m.quantity)}</span>,
    },
    ...(showCost ? [
      { id: 'unitCost', header: t(S.unitCost), align: 'right' as const, cell: (m: Movement) => money(m.unitCost), csv: (m: Movement) => m.unitCost },
      { id: 'value', header: t(S.value), align: 'right' as const, defaultHidden: true, cell: (m: Movement) => money(m.value), csv: (m: Movement) => m.value },
    ] : []),
    { id: 'ref', header: t(S.document), cell: refLink, csv: (m) => m.refCode },
    { id: 'note', header: t(C.note), cell: (m) => <span className="line-clamp-1 max-w-56 text-muted-foreground">{m.note ?? '—'}</span>, csv: (m) => m.note },
    { id: 'by', header: t(C.by), defaultHidden: true, cell: (m) => <div><div>{m.createdBy ?? '—'}</div><Muted>{dateTime(m.createdAt)}</Muted></div>, csv: (m) => m.createdBy },
  ];

  return (
    <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
      getRowId={(m) => m.id} storageKey="stock-movements" dense
      exportCsv={{ filename: 'stock-movements.csv', fetchAll: () => fetchAllPages<Movement>('/stock/movements', state.params) }}
      toolbar={
        <TableToolbar state={state} searchPlaceholder={t(S.movementsSearch)} filters={<>
          {wh.list.length > 1 && <FilterSelect state={state} name="warehouseId" placeholder={t(C.allWarehouses)} options={wh.options} />}
          <FilterSelect state={state} name="type" placeholder={t(S.allTypes)} options={Object.entries(MOVEMENT_LABEL).map(([value, ml]) => ({ value, label: t(ml.label) }))} />
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
          {state.filters.variantId && <Badge tone="blue" className="h-8 cursor-pointer px-3" onClick={() => state.setFilters({ variantId: '', q: '' })}>{t(S.oneProductLedger)}</Badge>}
        </>} />
      }
    />
  );
}

/** শুরু–শেষ তারিখ */
export function DateRange({ from, to, onChange }: { from?: string; to?: string; onChange: (from: string, to: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <Input type="date" value={from ?? ''} max={to || undefined} onChange={(e) => onChange(e.target.value, to ?? '')} className="num w-[9.5rem]" aria-label={t(C.fromDate)} />
      <span className="text-muted-foreground">–</span>
      <Input type="date" value={to ?? ''} min={from || undefined} onChange={(e) => onChange(from ?? '', e.target.value)} className="num w-[9.5rem]" aria-label={t(C.toDate)} />
    </div>
  );
}
