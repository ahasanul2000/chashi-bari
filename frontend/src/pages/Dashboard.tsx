import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowLeftRight, ArrowRight, Boxes, ChevronRight, HandCoins, Package, PackageX, Plus, Receipt, RotateCcw, ShoppingBag,
  ShoppingBasket, ShoppingCart, Store, TrendingDown, TrendingUp, Truck, Users, Wallet,
} from 'lucide-react';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { CodSummaryRow, Dashboard as DashboardData } from '@/lib/types';
import { cn, date, money, qty } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardHeader, Skeleton } from '@/components/ui/core';
import { StatCard } from '@/components/common';
import { EmptyState } from '@/components/data-table';
import { AreaTrend, TipRow } from './money/charts';
import { AccountIcon } from './money/shared';
import { t, type Msg } from '@/i18n';
import { D } from '@/i18n/purchasing';
import { F } from '@/i18n/finance';

const STAGES: { key: 'pending' | 'confirmed' | 'packed' | 'shipped'; label: Msg }[] = [
  { key: 'pending', label: D.stagePending }, { key: 'confirmed', label: D.stageConfirmed }, { key: 'packed', label: D.stagePacked }, { key: 'shipped', label: D.stageShipped },
];

export default function Dashboard() {
  const { me, can } = useAuth();
  const { data: d, isLoading } = useQuery({ queryKey: ['/dashboard'], queryFn: () => get<DashboardData>('/dashboard') });
  const cod = useQuery({ queryKey: ['/cod/summary'], queryFn: () => get<{ alertDays: number; rows: CodSummaryRow[] }>('/cod/summary'), enabled: can('cod.view') });
  const hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Dhaka' }));
  const greet = t(hour < 12 ? D.morning : hour < 17 ? D.afternoon : D.evening);
  const overdue = (cod.data?.rows ?? []).reduce((s, r) => s + r.overdue, 0);

  // টাকার KPI — যেটা আছে শুধু সেটা
  const kpis = d ? [
    d.sales && <StatCard key="today" label={t(D.todaySales)} value={money(d.sales.todaySales)} icon={ShoppingBag} hint={t(D.salesCountX(d.sales.todayCount))} to="/sales" />,
    d.sales && <StatCard key="month" label={t(D.monthSales)} value={money(d.sales.monthSales)} icon={ShoppingCart} hint={t(D.salesCountX(d.sales.monthCount))} to="/sales" />,
    d.monthProfit && <StatCard key="profit" label={t(D.monthNet)} value={<span className={cn(d.monthProfit.net < 0 && 'text-destructive')}>{money(d.monthProfit.net)}</span>} icon={d.monthProfit.net < 0 ? TrendingDown : TrendingUp}
      tone={d.monthProfit.net < 0 ? 'danger' : 'default'} hint={t(D.monthNetHint(money(d.monthProfit.beforeExpenses), money(d.monthProfit.expenses)))} to={can('reports.profit') ? '/reports?tab=profit' : undefined} />,
    d.courierDue != null && <StatCard key="cod" label={t(D.courierOwes)} value={money(d.courierDue)} icon={Truck} tone="info" hint={d.inTransit?.count ? t(D.inTransitCodX(d.inTransit.count, money(d.inTransit.cod))) : undefined} to="/cod" />,
    d.customerDue != null && <StatCard key="cdue" label={t(D.customerDue)} value={money(d.customerDue)} icon={Users} tone="warn" to={can('reports.sales') || can('reports.profit') ? '/reports?tab=dues' : '/customers'} />,
    d.supplierDue != null && <StatCard key="sdue" label={t(D.supplierDue)} value={money(d.supplierDue)} icon={HandCoins} tone="info" to="/suppliers?sort=due:desc" />,
  ].filter(Boolean) : [];

  const quick = [
    { to: '/orders/new', label: t(D.qaOrder), perm: 'orders.create', icon: Plus },
    { to: '/pos', label: t(D.qaPos), perm: 'pos.sell', icon: Store },
    { to: '/expenses?new=1', label: t(D.qaExpense), perm: 'expenses.create', icon: Receipt },
    { to: '/cod', label: t(D.qaPayout), perm: 'cod.payout', icon: Truck },
    { to: '/purchases/new', label: t(D.qaPurchase), perm: 'purchases.create', icon: ShoppingBasket },
    { to: '/stock/adjust', label: t(D.qaAdjust), perm: 'stock.adjust', icon: Boxes },
    { to: '/transfers/new', label: t(D.qaTransfer), perm: 'transfers.create', icon: ArrowLeftRight },
    { to: '/supplier-payments?new=1', label: t(D.qaPay), perm: 'suppliers.pay', icon: HandCoins },
  ].filter((x) => can(x.perm)).slice(0, 6);

  const alertCount = (d?.returnPending ?? 0) + (d?.courierAlerts ?? 0) + (overdue ? 1 : 0) + (d?.attention.length ?? 0);

  return (
    <>
      <PageHeader title={`${greet}, ${me?.name.split(' ')[0]}`} description={t(D.subtitle)}
        actions={<>
          <Can perm="purchases.create"><Button variant="outline" asChild><Link to="/purchases/new"><ShoppingBasket />{t(D.newPurchase)}</Link></Button></Can>
          <Can perm="orders.create" fallback={<Can perm="products.create"><Button asChild><Link to="/products/new"><Plus />{t(D.newProduct)}</Link></Button></Can>}>
            <Button asChild><Link to="/orders/new"><Plus />{t(D.newOrder)}</Link></Button>
          </Can>
        </>} />

      {isLoading && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div>}
      {kpis.length > 0 && <div className={cn('grid gap-4 sm:grid-cols-2', kpis.length >= 5 ? 'xl:grid-cols-3 2xl:grid-cols-6' : kpis.length === 4 ? 'xl:grid-cols-4' : 'xl:grid-cols-3')}>{kpis}</div>}

      {d?.pipeline && (
        <Card className={cn(kpis.length > 0 && 'mt-6')}>
          <CardHeader title={t(D.pipeline)} description={d.ordersToday != null ? t(D.ordersTodayX(d.ordersToday)) : t(D.pipelineDesc)}
            actions={<Button variant="ghost" size="sm" asChild><Link to="/orders">{t(D.seeAll)}<ArrowRight /></Link></Button>} />
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-b-xl bg-border sm:grid-cols-4">
            {STAGES.map((s, i) => {
              const v = d.pipeline?.[s.key];
              return (
                  <Link key={s.key} to={`/orders?status=${s.key}`} className="group relative bg-card px-5 py-4 transition-colors hover:bg-muted/40">
                    <p className="text-[13px] font-medium text-muted-foreground">{t(s.label)}</p>
                    <p className="mt-1 text-2xl font-semibold tracking-tight">{v?.count ?? 0}</p>
                    <p className="num text-xs text-muted-foreground">{money(v?.amount ?? 0)}</p>
                    {i < STAGES.length - 1 && <ChevronRight className="absolute right-2 top-1/2 hidden size-4 -translate-y-1/2 text-muted-foreground/50 sm:block" />}
                  </Link>
              );
            })}
          </div>
        </Card>
      )}

      {(d?.trend || d?.accounts) && (
        <div className={cn('mt-6 grid gap-6', d.trend && d.accounts && 'xl:grid-cols-[1.7fr_1fr]')}>
          {d.trend && <TrendCard trend={d.trend} />}
          {d.accounts && <AccountsCard accounts={d.accounts} />}
        </div>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader title={(d?.returnPending != null || can('cod.view')) ? t(D.alerts) : t(D.attention)} description={(d?.returnPending != null || can('cod.view')) ? t(D.alertsDesc) : t(D.attentionDesc)}
            actions={alertCount > 0 ? <Badge tone="amber" className="num">{alertCount}</Badge> : undefined} />
          <div className="divide-y">
            {isLoading && Array.from({ length: 4 }).map((_, i) => <div key={i} className="px-5 py-3"><Skeleton className="h-5 w-2/3" /></div>)}
            {!!d?.returnPending && (
              <AlertRow to="/orders?tab=receive" icon={RotateCcw} tone="amber" text={t(D.returnsWaiting(d.returnPending))} />
            )}
            {!!d?.courierAlerts && (
              <AlertRow to="/orders?tab=attention" icon={AlertTriangle} tone="red" text={t(D.courierAlerts(d.courierAlerts))} />
            )}
            {overdue > 0 && cod.data && <AlertRow to="/cod" icon={Truck} tone="red" text={t(D.codOverdue(overdue, cod.data.alertDays))} />}
            {d && alertCount === 0 && <div className="py-12"><EmptyState icon={<Boxes className="size-5" />} title={t(D.allGood)} description={t(D.noLow)} /></div>}
            {d?.attention.map((a) => (
              <Link key={a.id} to={`/stock?q=${encodeURIComponent(a.sku)}`} className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-muted/40">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"><Package className="size-4" /></span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{a.productName}{a.variantName && <span className="text-muted-foreground"> — {a.variantName}</span>}</div>
                  <div className="num text-xs text-muted-foreground">{t(D.minimumX(a.sku, qty(a.minStock)))}</div>
                </div>
                <Badge tone={a.onHand <= 0 ? 'red' : 'amber'} className="num">{a.onHand <= 0 ? t(D.out) : t(D.leftX(qty(a.onHand)))}</Badge>
              </Link>
            ))}
            {d && d.attention.length > 0 && (
              <div className="px-5 py-2"><Button variant="link" size="sm" asChild><Link to="/stock?status=low">{t(D.seeAll)}<ArrowRight /></Link></Button></div>
            )}
          </div>
        </Card>

        {quick.length > 0 && (
          <Card className="h-fit">
            <CardHeader title={t(D.quickActions)} />
            <div className="grid gap-2 p-4">
              {quick.map((x) => (
                <Link key={x.to} to={x.to} className="group flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors hover:border-primary/40 hover:bg-secondary/50">
                  <span className="flex size-8 items-center justify-center rounded-md bg-secondary text-primary"><x.icon className="size-4" /></span>
                  <span className="flex-1 font-medium">{x.label}</span>
                  <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              ))}
            </div>
          </Card>
        )}
      </div>

      <h2 className="mb-3 mt-8 text-sm font-semibold text-muted-foreground">{t(D.stockSection)}</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {can('products.cost') && <StatCard label={t(D.stockValue)} value={money(d?.stockValue)} icon={Wallet} loading={isLoading} hint={t(D.atAvgCost)} to="/stock" />}
        <StatCard label={t(D.products)} value={d ? `${d.products}` : ''} icon={Package} loading={isLoading} hint={d ? t(D.variantsX(d.variants)) : undefined} to="/products" />
        <StatCard label={t(D.lowStock)} value={d?.lowStock} icon={AlertTriangle} tone="warn" loading={isLoading} hint={t(D.belowMin)} to="/stock?status=low" />
        <StatCard label={t(D.outOfStock)} value={d?.outOfStock} icon={PackageX} tone="danger" loading={isLoading} to="/stock?status=out" />
        {d?.purchasesThisMonth && <StatCard label={t(D.thisMonthPurchases)} value={money(d.purchasesThisMonth.total)} icon={ShoppingBasket} hint={t(D.purchasesX(d.purchasesThisMonth.count))} to="/purchases" />}
        <StatCard label={t(D.inTransit)} value={d?.transfersInTransit} icon={ArrowLeftRight} loading={isLoading} to="/transfers?status=in_transit" />
        <StatCard label={t(D.customers)} value={d?.customers} icon={Users} loading={isLoading} to="/customers" />
      </div>
    </>
  );
}

function AlertRow({ to, icon: Icon, tone, text }: { to: string; icon: typeof Truck; tone: 'amber' | 'red'; text: string }) {
  return (
    <Link to={to} className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-muted/40">
      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-md', tone === 'red' ? 'bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300')}><Icon className="size-4" /></span>
      <span className="flex-1 text-sm font-medium">{text}</span>
      <ArrowRight className="size-4 text-muted-foreground" />
    </Link>
  );
}

function TrendCard({ trend }: { trend: NonNullable<DashboardData['trend']> }) {
  const [table, setTable] = useState(false);
  const total = trend.reduce((s, x) => s + x.sales, 0), count = trend.reduce((s, x) => s + x.orders, 0);
  const label = (x: { date: string }) => date(x.date).replace(/ \d{4}$/, '');
  return (
    <Card className="min-w-0">
      <CardHeader title={t(F.salesTrend)} description={t(F.salesTrendTotal(money(total), count))}
        actions={<Button variant="ghost" size="sm" onClick={() => setTable((v) => !v)} aria-expanded={table}>{t(table ? F.chartHide : F.chartTable)}</Button>} />
      <div className="p-5">
        {table ? (
          <div className="relative max-h-56 overflow-y-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-[13px] text-muted-foreground"><tr><th className="px-3 py-1.5 text-left font-medium">{t(F.period)}</th><th className="px-3 py-1.5 text-right font-medium">{t(F.orders)}</th><th className="px-3 py-1.5 text-right font-medium">{t(F.rSales)}</th></tr></thead>
              <tbody>{[...trend].reverse().map((x) => <tr key={x.date} className="border-t"><td className="px-3 py-1.5">{date(x.date)}</td><td className="num px-3 py-1.5 text-right">{x.orders}</td><td className="num px-3 py-1.5 text-right">{money(x.sales)}</td></tr>)}</tbody>
            </table>
          </div>
        ) : (
          <AreaTrend ariaLabel={t(F.salesTrend)} height={220} points={trend.map((x) => ({ label: label(x), value: x.sales }))}
            tooltip={(i) => <><div className="mb-1 font-medium">{date(trend[i].date)}</div><TipRow label={t(F.rSales)} value={money(trend[i].sales)} /><div className="mt-0.5 text-muted-foreground">{t(F.ordersX(trend[i].orders))}</div></>} />
        )}
      </div>
    </Card>
  );
}

function AccountsCard({ accounts }: { accounts: NonNullable<DashboardData['accounts']> }) {
  const { can } = useAuth();
  const total = accounts.reduce((s, a) => s + a.balance, 0);
  const link = can('accounts.view');
  return (
    <Card className="h-fit">
      <CardHeader title={t(D.moneyInAccounts)} description={t(D.totalX(money(total)))}
        actions={link ? <Button variant="ghost" size="sm" asChild><Link to="/accounts">{t(D.seeAll)}<ArrowRight /></Link></Button> : undefined} />
      <div className="divide-y">
        {accounts.map((a) => {
          const body = <>
            <AccountIcon type={a.type} className="size-8 [&_svg]:size-4" />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{a.name}</span>
            <span className={cn('num text-sm font-semibold', a.balance < 0 && 'text-destructive')}>{money(a.balance)}</span>
          </>;
          return link
            ? <Link key={a.id} to={`/accounts/${a.id}`} className="flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-muted/40">{body}</Link>
            : <div key={a.id} className="flex items-center gap-3 px-5 py-2.5">{body}</div>;
        })}
        {!accounts.length && <p className="px-5 py-8 text-center text-sm text-muted-foreground">{t(F.noAccounts)}</p>}
      </div>
    </Card>
  );
}
