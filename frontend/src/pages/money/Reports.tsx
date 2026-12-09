import { useMemo, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BarChart3, Download, Printer, TrendingDown, TrendingUp } from 'lucide-react';
import { errMsg, get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { OrderChannel } from '@/lib/types';
import { cn, date, downloadCsv, money, qty, today } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardHeader, Skeleton } from '@/components/ui/core';
import { LineTabs } from '@/components/ui/overlay';
import { DataTable, EmptyState, TableToolbar, useClientList, useListState, type Column } from '@/components/data-table';
import { Muted } from '@/components/common';
import { CHANNEL } from '@/components/sales';
import { DateRangePicker } from '@/components/ui/date-picker';
import { BarList, GroupedColumns, Legend, RateMeter } from './charts';
import { pct, useUrlRange } from './shared';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { F } from '@/i18n/finance';

/* ───────── ধরন ───────── */
interface PL { sales: number; keptAdvance: number; revenue: number; cogs: number; grossProfit: number; courierCost: number; packaging: number; returnLoss: number; expenses: number; stockLoss: number; netProfit: number; orders: number; returns: number }
interface ProfitRes { rows: (PL & { period: string })[]; total: PL; expensesByType: { label: string; amount: number; n: number }[]; byChannel: { channel: OrderChannel; orders: number; sales: number }[] }
interface ProductRow { id: number; sku: string; variantName: string; productName: string; category: string | null; qty: number; sales: number; returned: number; orders: number; cogs?: number; profit?: number; margin?: number | null }
interface CourierRow { id: number; name: string; provider: string; shipped: number; delivered: number; partial: number; returned: number; inTransit: number; collected: number; charges: number; returnRate: number }
interface SourceRow { source: string; orders: number; delivered: number; returned: number; cancelled: number; sales: number }
interface DueRow { id: number; code: string; name: string; phone: string | null; creditLimit: number | null; due: number; d30: number; d60: number; d60plus: number; oldest: string | null }
type Dues = { rows: DueRow[]; total: { due: number; d30: number; d60: number; d60plus: number } };

const PRINT_CSS = `@media print {
  aside, header, .no-print { display: none !important; }
  html, body, #root, #root > div, main, .h-dvh { height: auto !important; overflow: visible !important; }
  main > div { max-width: none !important; padding: 0 !important; }
  .print-only { display: block !important; }
  .shadow-xs, .shadow-lg { box-shadow: none !important; }
}`;

/** সময়ের নাম: দিন → 09 Dec, মাস → Dec 2026, বছর → 2026 */
const periodLabel = (p: string) => {
  if (/^\d{4}-\d{2}-\d{2}/.test(p)) return date(p.slice(0, 10)).replace(/ \d{4}$/, '');
  if (/^\d{4}-\d{2}$/.test(p)) return date(`${p}-01`).replace(/^\d{2} /, '');
  return p;
};

function useReport<T>(url: string, params: Record<string, unknown>, enabled = true) {
  return useQuery({ queryKey: [url, params], queryFn: () => get<T>(url, params), placeholderData: keepPreviousData, enabled });
}

export default function Reports() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const range = useUrlRange();
  const tabs = [
    ...(can('reports.profit', 'products.cost') ? [{ value: 'profit', label: t(F.tabProfit) }] : []),
    ...(can('reports.sales') ? [{ value: 'products', label: t(F.tabProducts) }, { value: 'couriers', label: t(F.tabCouriers) }, { value: 'sources', label: t(F.tabSources) }] : []),
    ...(can('customers.balance') ? [{ value: 'dues', label: t(F.tabDues) }] : []),
  ];
  const tab = tabs.find((x) => x.value === sp.get('tab'))?.value ?? tabs[0]?.value;
  const setTab = (v: string) => setSp((p) => { const n = new URLSearchParams(p); n.set('tab', v); for (const k of [...n.keys()]) if (k.startsWith('p.')) n.delete(k); return n; }, { replace: true });
  const params = { from: range.from, to: range.to };

  return (
    <>
      <style>{PRINT_CSS}</style>
      <PageHeader title={t(F.reportsTitle)} description={t(F.reportsSubtitle)}
        actions={<Button variant="outline" className="no-print" onClick={() => window.print()}><Printer />{t(C.print)}</Button>} />

      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        {tab !== 'dues' && <DateRangePicker from={range.from} to={range.to} onChange={range.set} max={today()} />}
      </div>
      <div className="no-print mb-5"><LineTabs value={tab ?? ''} onChange={setTab} items={tabs} /></div>

      {/* কাগজে: কোন report, কোন সময় */}
      <div className="print-only mb-4 hidden">
        <h2 className="text-lg font-semibold">{tabs.find((x) => x.value === tab)?.label}</h2>
        <p className="text-sm">{tab !== 'dues' && `${date(range.from)} – ${date(range.to)} · `}{t(F.printedOn(date(today())))}</p>
      </div>

      {tab === 'profit' && <ProfitTab params={params} />}
      {tab === 'products' && <ProductsTab params={params} />}
      {tab === 'couriers' && <CouriersTab params={params} />}
      {tab === 'sources' && <SourcesTab params={params} />}
      {tab === 'dues' && <DuesTab />}
    </>
  );
}

function CsvButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return <Button variant="outline" size="sm" className="no-print" onClick={onClick} disabled={disabled}><Download />CSV</Button>;
}

const fileSuffix = (p: { from: string; to: string }) => `${p.from}_${p.to}`;

/* ───────── লাভ-ক্ষতি ───────── */
function ProfitTab({ params }: { params: { from: string; to: string } }) {
  const [sp, setSp] = useSearchParams();
  const group = (['day', 'month', 'year'].includes(sp.get('group') ?? '') ? sp.get('group') : 'day') as 'day' | 'month' | 'year';
  const setGroup = (g: string) => setSp((p) => { const n = new URLSearchParams(p); if (g === 'day') n.delete('group'); else n.set('group', g); return n; }, { replace: true });
  const { data, isLoading, isFetching, error } = useReport<ProfitRes>('/reports/profit', { ...params, group });

  if (isLoading) return <div className="grid gap-4 lg:grid-cols-[22rem_1fr]"><Skeleton className="h-96" /><Skeleton className="h-96" /></div>;
  if (error || !data) return <Card className="py-14 text-center text-sm text-destructive">{error ? errMsg(error) : ''}</Card>;
  const T = data.total;
  const margin = T.revenue ? (T.netProfit / T.revenue) * 100 : null;
  const empty = !data.rows.length;

  const cols: { key: keyof PL; label: string; neg?: boolean; strong?: boolean }[] = [
    { key: 'orders', label: t(F.orders) }, { key: 'sales', label: t(F.rSales) }, { key: 'keptAdvance', label: t(F.rKeptAdvance) }, { key: 'revenue', label: t(F.rRevenue), strong: true },
    { key: 'cogs', label: t(F.rCogs), neg: true }, { key: 'grossProfit', label: t(F.rGross), strong: true }, { key: 'courierCost', label: t(F.rCourier), neg: true },
    { key: 'packaging', label: t(F.rPackaging), neg: true }, { key: 'returnLoss', label: t(F.rReturnLoss), neg: true }, { key: 'expenses', label: t(F.rExpenses), neg: true },
    { key: 'stockLoss', label: t(F.rStockLoss), neg: true }, { key: 'netProfit', label: t(F.rNet), strong: true },
  ];
  const csv = () => downloadCsv(`profit-${fileSuffix(params)}.csv`, [t(F.period), ...cols.map((c) => c.label), t(F.returns)],
    [...data.rows.map((r) => [r.period, ...cols.map((c) => r[c.key]), r.returns]), [t(C.total), ...cols.map((c) => T[c.key]), T.returns]]);

  return (
    <div className={cn('space-y-6 transition-opacity', isFetching && 'opacity-70')}>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <Card>
          <CardHeader title={t(F.statement)} description={t(F.ordersReturnsX(T.orders, T.returns))} />
          <dl className="space-y-1.5 p-5 text-sm">
            <StRow label={t(F.rSales)} v={T.sales} />
            <StRow label={<span title={t(F.rKeptAdvanceHint)}>+ {t(F.rKeptAdvance)}</span>} v={T.keptAdvance} />
            <StRow label={t(F.rRevenue)} v={T.revenue} strong />
            <StRow label={`− ${t(F.rCogs)}`} v={T.cogs} />
            <StRow label={t(F.rGross)} v={T.grossProfit} strong hint={T.revenue ? pct((T.grossProfit / T.revenue) * 100) : undefined} />
            <StRow label={`− ${t(F.rCourier)}`} v={T.courierCost} />
            <StRow label={`− ${t(F.rPackaging)}`} v={T.packaging} />
            <StRow label={`− ${t(F.rReturnLoss)}`} v={T.returnLoss} />
            <StRow label={`− ${t(F.rExpenses)}`} v={T.expenses} />
            <StRow label={`− ${t(F.rStockLoss)}`} v={T.stockLoss} />
            <div className={cn('mt-3 rounded-lg px-4 py-3', T.netProfit >= 0 ? 'bg-emerald-50 dark:bg-emerald-950/40' : 'bg-red-50 dark:bg-red-950/40')}>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-2 font-semibold">{T.netProfit >= 0 ? <TrendingUp className="size-4 text-emerald-600 dark:text-emerald-400" /> : <TrendingDown className="size-4 text-destructive" />}{t(T.netProfit >= 0 ? F.rNet : F.rNetLoss)}</dt>
                <dd className={cn('text-2xl font-semibold tracking-tight', T.netProfit < 0 && 'text-destructive')}>{money(T.netProfit)}</dd>
              </div>
              {margin != null && <p className="mt-0.5 text-right text-xs text-muted-foreground">{t(F.marginX(String(Math.round(margin * 10) / 10)))}</p>}
            </div>
          </dl>
        </Card>

        <Card className="min-w-0">
          <CardHeader title={t(F.revenueVsProfit)} description={t(F.revenueVsProfitDesc)} actions={
            <div className="no-print inline-flex rounded-lg bg-muted p-0.5" role="group" aria-label={t(F.groupBy)}>
              {(['day', 'month', 'year'] as const).map((g) => (
                <button key={g} type="button" onClick={() => setGroup(g)} aria-pressed={group === g}
                  className={cn('rounded-md px-3 py-1 text-[13px] font-medium transition', group === g ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                  {t(g === 'day' ? F.groupDay : g === 'month' ? F.groupMonth : F.groupYear)}
                </button>
              ))}
            </div>
          } />
          <div className="p-5">
            {empty ? <div className="py-16"><EmptyState icon={<BarChart3 className="size-5" />} title={t(F.noData)} description={t(F.noDataHint)} /></div> : <>
              <div className="mb-3"><Legend items={[{ label: t(F.rRevenue), series: 0 }, { label: t(F.rNet), series: 1 }]} /></div>
              <GroupedColumns ariaLabel={t(F.revenueVsProfit)} series={[{ label: t(F.rRevenue) }, { label: t(F.rNet) }]}
                rows={data.rows.map((r) => ({ label: periodLabel(r.period), values: [r.revenue, r.netProfit] }))} height={260} />
            </>}
          </div>
        </Card>
      </div>

      {!empty && (
        <Card className="overflow-hidden">
          <CardHeader title={t(F.periodTable)} actions={<CsvButton onClick={csv} />} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-[13px] text-muted-foreground">
                <tr>
                  <th className="sticky left-0 bg-muted px-3 py-2.5 text-left font-medium">{t(F.period)}</th>
                  {cols.map((c) => <th key={c.key} className={cn('whitespace-nowrap px-3 py-2.5 text-right font-medium', c.strong && 'text-foreground')}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.period} className="border-t hover:bg-muted/40">
                    <td className="sticky left-0 whitespace-nowrap bg-card px-3 py-2 font-medium">{periodLabel(r.period)}</td>
                    {cols.map((c) => <td key={c.key} className={cn('num whitespace-nowrap px-3 py-2 text-right', c.strong && 'font-medium', c.key === 'netProfit' && r.netProfit < 0 && 'text-destructive', c.neg && 'text-muted-foreground')}>{c.key === 'orders' ? r.orders : money(r[c.key])}</td>)}
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 bg-muted/40 font-semibold">
                <tr>
                  <td className="sticky left-0 bg-muted px-3 py-2.5">{t(C.total)}</td>
                  {cols.map((c) => <td key={c.key} className={cn('num whitespace-nowrap px-3 py-2.5 text-right', c.key === 'netProfit' && T.netProfit < 0 && 'text-destructive')}>{c.key === 'orders' ? T.orders : money(T[c.key])}</td>)}
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title={t(F.expensesByType)} description={money(T.expenses)} />
          <div className="p-5">
            <BarList items={[...data.expensesByType].sort((a, b) => b.amount - a.amount).map((e) => ({ label: e.label, value: e.amount, hint: `×${e.n}` }))}
              empty={<p className="py-6 text-center text-sm text-muted-foreground">{t(C.empty)}</p>} />
          </div>
        </Card>
        <Card>
          <CardHeader title={t(F.salesByChannel)} description={money(T.sales)} />
          <div className="p-5">
            <BarList items={data.byChannel.map((c) => ({ label: t(CHANNEL[c.channel] ?? F.typeOther), value: c.sales, hint: t(F.ordersX(c.orders)) }))}
              empty={<p className="py-6 text-center text-sm text-muted-foreground">{t(C.empty)}</p>} />
          </div>
        </Card>
      </div>
    </div>
  );
}

function StRow({ label, v, strong, hint }: { label: ReactNode; v: number; strong?: boolean; hint?: string }) {
  return (
    <div className={cn('flex items-center justify-between gap-4', strong ? 'border-t pt-2 font-semibold' : 'text-muted-foreground')}>
      <dt>{label}{hint && <span className="ml-2 text-xs font-normal text-muted-foreground">{hint}</span>}</dt>
      <dd className={cn('num', strong ? 'text-foreground' : '', v < 0 && 'text-destructive')}>{money(v)}</dd>
    </div>
  );
}

/* ───────── পণ্য ───────── */
function ProductsTab({ params }: { params: { from: string; to: string } }) {
  const { data, isLoading, isFetching, error } = useReport<{ rows: ProductRow[] }>('/reports/products', params);
  const state = useListState({ prefix: 'p', defaultSort: 'sales:desc', pageSize: 50 });
  const hasProfit = data?.rows.some((r) => r.profit !== undefined) ?? false;
  const columns: Column<ProductRow>[] = useMemo(() => [
    { id: 'product', header: t(C.product), fixed: true, sortValue: (r) => r.productName, cell: (r) => <div><div className="font-medium">{r.productName}{r.variantName && <span className="text-muted-foreground"> — {r.variantName}</span>}</div><Muted className="num">{r.sku}{r.category && ` · ${r.category}`}</Muted></div>, csv: (r) => `${r.productName} ${r.variantName ?? ''}`.trim() },
    { id: 'sku', header: 'SKU', defaultHidden: true, cell: (r) => r.sku, csv: (r) => r.sku },
    { id: 'orders', header: t(F.orders), align: 'right', sortValue: (r) => r.orders, cell: (r) => r.orders, csv: (r) => r.orders },
    { id: 'qty', header: t(F.qtySold), align: 'right', sortValue: (r) => r.qty, cell: (r) => qty(r.qty), csv: (r) => r.qty },
    { id: 'returned', header: t(F.returned), align: 'right', sortValue: (r) => r.returned, cell: (r) => (r.returned ? <span className="text-destructive">{qty(r.returned)}</span> : <Muted>0</Muted>), csv: (r) => r.returned },
    { id: 'sales', header: t(F.rSales), align: 'right', sortValue: (r) => r.sales, cell: (r) => <span className="font-medium">{money(r.sales)}</span>, csv: (r) => r.sales },
    ...(hasProfit ? [
      { id: 'cogs', header: t(F.rCogs), align: 'right' as const, defaultHidden: true, sortValue: (r: ProductRow) => r.cogs ?? 0, cell: (r: ProductRow) => money(r.cogs), csv: (r: ProductRow) => r.cogs },
      { id: 'profit', header: t(F.profit), align: 'right' as const, sortValue: (r: ProductRow) => r.profit ?? 0, cell: (r: ProductRow) => <span className={cn((r.profit ?? 0) < 0 && 'text-destructive')}>{money(r.profit)}</span>, csv: (r: ProductRow) => r.profit },
      { id: 'margin', header: t(F.margin), align: 'right' as const, sortValue: (r: ProductRow) => r.margin ?? -1e9, cell: (r: ProductRow) => <MarginBadge m={r.margin} />, csv: (r: ProductRow) => r.margin },
    ] : []),
  ], [hasProfit]);
  const list = useClientList(data?.rows, columns, state, (r) => `${r.productName} ${r.variantName} ${r.sku} ${r.category ?? ''}`);
  const cols = columns.filter((c) => c.csv);
  return (
    <DataTable columns={columns} rows={list.rows} total={list.total} state={state} loading={isLoading} fetching={isFetching} error={error} getRowId={(r) => r.id} storageKey="report-products"
      empty={<EmptyState icon={<BarChart3 className="size-5" />} title={t(state.q ? C.noMatch : F.noData)} />}
      toolbar={<TableToolbar state={state} searchPlaceholder={t(F.productSearchPh)} actions={
        <CsvButton disabled={!list.all.length} onClick={() => downloadCsv(`products-${fileSuffix(params)}.csv`, cols.map((c) => (typeof c.header === 'string' ? c.header : c.id)), list.all.map((r) => cols.map((c) => c.csv!(r))))} />
      } />} />
  );
}

function MarginBadge({ m }: { m: number | null | undefined }) {
  if (m == null) return <Muted>—</Muted>;
  return <Badge tone={m < 0 ? 'red' : m < 15 ? 'amber' : 'green'} className="num">{pct(m)}</Badge>;
}

/* ───────── courier ───────── */
function CouriersTab({ params }: { params: { from: string; to: string } }) {
  const { data, isLoading, isFetching, error } = useReport<{ rows: CourierRow[] }>('/reports/couriers', params);
  const state = useListState({ prefix: 'p', defaultSort: 'shipped:desc', pageSize: 50 });
  const deliveryRate = (r: CourierRow) => { const done = r.delivered + r.partial + r.returned; return done ? ((r.delivered + r.partial) / done) * 100 : 0; };
  const columns: Column<CourierRow>[] = [
    { id: 'name', header: t(F.courier), fixed: true, sortValue: (r) => r.name, cell: (r) => <div><div className="font-medium">{r.name}</div><Muted className="capitalize">{r.provider}</Muted></div>, csv: (r) => r.name },
    { id: 'shipped', header: t(F.shipped), align: 'right', sortValue: (r) => r.shipped, cell: (r) => r.shipped, csv: (r) => r.shipped },
    { id: 'delivered', header: t(F.delivered), align: 'right', sortValue: (r) => r.delivered, cell: (r) => r.delivered, csv: (r) => r.delivered },
    { id: 'partial', header: t(F.partial), align: 'right', sortValue: (r) => r.partial, cell: (r) => r.partial, csv: (r) => r.partial },
    { id: 'returned', header: t(F.returned), align: 'right', sortValue: (r) => r.returned, cell: (r) => r.returned, csv: (r) => r.returned },
    { id: 'inTransit', header: t(F.inTransit), align: 'right', sortValue: (r) => r.inTransit, cell: (r) => r.inTransit, csv: (r) => r.inTransit },
    { id: 'deliveryRate', header: t(F.deliveryRate), sortValue: (r) => deliveryRate(r), cell: (r) => <RateMeter value={deliveryRate(r)} goodHigh />, csv: (r) => Math.round(deliveryRate(r) * 10) / 10 },
    { id: 'returnRate', header: t(F.returnRate), sortValue: (r) => r.returnRate, cell: (r) => <RateMeter value={r.returnRate} />, csv: (r) => r.returnRate },
    { id: 'collected', header: t(F.collected), align: 'right', sortValue: (r) => r.collected, cell: (r) => <span className="font-medium">{money(r.collected)}</span>, csv: (r) => r.collected },
    { id: 'charges', header: t(F.charges), align: 'right', sortValue: (r) => r.charges, cell: (r) => money(r.charges), csv: (r) => r.charges },
  ];
  const list = useClientList(data?.rows, columns, state);
  return (
    <DataTable columns={columns} rows={list.rows} total={undefined} state={state} loading={isLoading} fetching={isFetching} error={error} getRowId={(r) => r.id}
      empty={<EmptyState icon={<BarChart3 className="size-5" />} title={t(F.noData)} description={t(F.noDataHint)} />}
      toolbar={<div className="flex justify-end"><CsvButton disabled={!list.all.length} onClick={() => downloadCsv(`couriers-${fileSuffix(params)}.csv`, columns.map((c) => String(c.header)), list.all.map((r) => columns.map((c) => c.csv!(r))))} /></div>} />
  );
}

/* ───────── উৎস ───────── */
function SourcesTab({ params }: { params: { from: string; to: string } }) {
  const { data, isLoading, isFetching, error } = useReport<{ rows: SourceRow[] }>('/reports/sources', params);
  const state = useListState({ prefix: 'p', defaultSort: 'orders:desc', pageSize: 50 });
  const name = (r: SourceRow) => (!r.source || r.source === '—' ? t(F.noSource) : r.source);
  const dRate = (r: SourceRow) => (r.orders ? (r.delivered / r.orders) * 100 : 0);
  const columns: Column<SourceRow>[] = [
    { id: 'source', header: t(F.source), fixed: true, sortValue: name, cell: (r) => <span className="font-medium">{name(r)}</span>, csv: name },
    { id: 'orders', header: t(F.orders), align: 'right', sortValue: (r) => r.orders, cell: (r) => r.orders, csv: (r) => r.orders },
    { id: 'delivered', header: t(F.delivered), align: 'right', sortValue: (r) => r.delivered, cell: (r) => r.delivered, csv: (r) => r.delivered },
    { id: 'returned', header: t(F.returned), align: 'right', sortValue: (r) => r.returned, cell: (r) => r.returned, csv: (r) => r.returned },
    { id: 'cancelled', header: t(F.cancelled), align: 'right', sortValue: (r) => r.cancelled, cell: (r) => r.cancelled, csv: (r) => r.cancelled },
    { id: 'rate', header: t(F.deliveryRate), sortValue: dRate, cell: (r) => <RateMeter value={dRate(r)} goodHigh />, csv: (r) => Math.round(dRate(r) * 10) / 10 },
    { id: 'sales', header: t(F.rSales), align: 'right', sortValue: (r) => r.sales, cell: (r) => <span className="font-medium">{money(r.sales)}</span>, csv: (r) => r.sales },
  ];
  const list = useClientList(data?.rows, columns, state);
  return (
    <DataTable columns={columns} rows={list.rows} total={undefined} state={state} loading={isLoading} fetching={isFetching} error={error} getRowId={(r) => r.source}
      empty={<EmptyState icon={<BarChart3 className="size-5" />} title={t(F.noData)} description={t(F.noDataHint)} />}
      toolbar={<div className="flex justify-end"><CsvButton disabled={!list.all.length} onClick={() => downloadCsv(`sources-${fileSuffix(params)}.csv`, columns.map((c) => String(c.header)), list.all.map((r) => columns.map((c) => c.csv!(r))))} /></div>} />
  );
}

/* ───────── customer-এর বাকি ───────── */
function DuesTab() {
  const { data, isLoading, isFetching, error } = useReport<Dues>('/reports/receivables', {});
  const state = useListState({ prefix: 'p', defaultSort: 'due:desc', pageSize: 50 });
  const columns: Column<DueRow>[] = [
    { id: 'name', header: t(F.customer), fixed: true, sortValue: (r) => r.name, cell: (r) => <div><Link to={`/customers/${r.id}`} className="font-medium hover:text-primary hover:underline">{r.name}</Link><Muted className="num block">{r.code}{r.phone && ` · ${r.phone}`}</Muted></div>, csv: (r) => r.name },
    { id: 'phone', header: t(C.phone), defaultHidden: true, cell: (r) => r.phone, csv: (r) => r.phone },
    { id: 'creditLimit', header: t(F.creditLimit), align: 'right', sortValue: (r) => r.creditLimit ?? 0, cell: (r) => (r.creditLimit ? money(r.creditLimit) : <Muted>—</Muted>), csv: (r) => r.creditLimit },
    { id: 'd30', header: t(F.d30), align: 'right', sortValue: (r) => r.d30, cell: (r) => (r.d30 ? money(r.d30) : <Muted>—</Muted>), csv: (r) => r.d30 },
    { id: 'd60', header: t(F.d60), align: 'right', sortValue: (r) => r.d60, cell: (r) => (r.d60 ? <span className="text-amber-700 dark:text-amber-400">{money(r.d60)}</span> : <Muted>—</Muted>), csv: (r) => r.d60 },
    { id: 'd60plus', header: t(F.d60plus), align: 'right', sortValue: (r) => r.d60plus, cell: (r) => (r.d60plus ? <span className="font-medium text-destructive">{money(r.d60plus)}</span> : <Muted>—</Muted>), csv: (r) => r.d60plus },
    { id: 'due', header: t(F.due), align: 'right', sortValue: (r) => r.due, cell: (r) => <span className="inline-flex items-center gap-2 font-semibold">{r.creditLimit && r.due > r.creditLimit ? <Badge tone="red">{t(F.overLimit)}</Badge> : null}{money(r.due)}</span>, csv: (r) => r.due },
    { id: 'oldest', header: t(F.oldest), sortValue: (r) => r.oldest ?? '', cell: (r) => <span className="whitespace-nowrap">{date(r.oldest)}</span>, csv: (r) => r.oldest },
  ];
  const list = useClientList(data?.rows, columns, state, (r) => `${r.name} ${r.code} ${r.phone ?? ''}`);
  const T = data?.total;
  const td = 'num px-3 py-2.5 text-right';
  return (
    <DataTable columns={columns} rows={list.rows} total={list.total} state={state} loading={isLoading} fetching={isFetching} error={error} getRowId={(r) => r.id}
      empty={<EmptyState icon={<BarChart3 className="size-5" />} title={t(state.q ? C.noMatch : F.noDues)} />}
      footer={T && list.total > 0 && !state.q ? (
        <tfoot className="border-t-2 bg-muted/40 font-semibold">
          <tr><td className="px-3 py-2.5">{t(C.total)}</td><td /><td className={td}>{money(T.d30)}</td><td className={td}>{money(T.d60)}</td><td className={cn(td, 'text-destructive')}>{money(T.d60plus)}</td><td className={td}>{money(T.due)}</td><td /></tr>
        </tfoot>
      ) : undefined}
      toolbar={<TableToolbar state={state} actions={
        <CsvButton disabled={!list.all.length} onClick={() => downloadCsv(`customer-dues-${today()}.csv`, columns.map((c) => String(c.header)), [...list.all.map((r) => columns.map((c) => c.csv!(r))), ...(T ? [[t(C.total), '', '', T.d30, T.d60, T.d60plus, T.due, '']] : [])])} />
      } />} />
  );
}
