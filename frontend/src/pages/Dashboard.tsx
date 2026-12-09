import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeftRight, ArrowRight, Boxes, HandCoins, Package, PackageX, Plus, ShoppingBasket, Users, Wallet } from 'lucide-react';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Dashboard as DashboardData } from '@/lib/types';
import { money, qty } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardHeader, Skeleton } from '@/components/ui/core';
import { StatCard } from '@/components/common';
import { EmptyState } from '@/components/data-table';
import { t } from '@/i18n';
import { D } from '@/i18n/purchasing';

export default function Dashboard() {
  const { me, can } = useAuth();
  const { data: d, isLoading } = useQuery({ queryKey: ['/dashboard'], queryFn: () => get<DashboardData>('/dashboard') });
  const hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Dhaka' }));
  const greet = t(hour < 12 ? D.morning : hour < 17 ? D.afternoon : D.evening);

  return (
    <>
      <PageHeader title={`${greet}, ${me?.name.split(' ')[0]}`} description={t(D.subtitle)}
        actions={<>
          <Can perm="purchases.create"><Button variant="outline" asChild><Link to="/purchases/new"><ShoppingBasket />{t(D.newPurchase)}</Link></Button></Can>
          <Can perm="products.create"><Button asChild><Link to="/products/new"><Plus />{t(D.newProduct)}</Link></Button></Can>
        </>} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {can('products.cost') && <StatCard label={t(D.stockValue)} value={money(d?.stockValue)} icon={Wallet} loading={isLoading} hint={t(D.atAvgCost)} to="/stock" />}
        <StatCard label={t(D.products)} value={d ? `${d.products}` : ''} icon={Package} loading={isLoading} hint={d ? t(D.variantsX(d.variants)) : undefined} to="/products" />
        <StatCard label={t(D.lowStock)} value={d?.lowStock} icon={AlertTriangle} tone="warn" loading={isLoading} hint={t(D.belowMin)} to="/stock?status=low" />
        <StatCard label={t(D.outOfStock)} value={d?.outOfStock} icon={PackageX} tone="danger" loading={isLoading} to="/stock?status=out" />
        {can('suppliers.balance') && <StatCard label={t(D.supplierDue)} value={money(d?.supplierDue)} icon={HandCoins} tone="info" loading={isLoading} to="/suppliers?sort=due:desc" />}
        {can('suppliers.balance') && <StatCard label={t(D.thisMonthPurchases)} value={money(d?.purchasesThisMonth?.total)} icon={ShoppingBasket} loading={isLoading} hint={d?.purchasesThisMonth ? t(D.purchasesX(d.purchasesThisMonth.count)) : undefined} to="/purchases" />}
        <StatCard label={t(D.inTransit)} value={d?.inTransit} icon={ArrowLeftRight} loading={isLoading} to="/transfers?status=in_transit" />
        <StatCard label={t(D.customers)} value={d?.customers} icon={Users} loading={isLoading} to="/customers" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader title={t(D.attention)} description={t(D.attentionDesc)}
            actions={<Button variant="ghost" size="sm" asChild><Link to="/stock?status=low">{t(D.seeAll)}<ArrowRight /></Link></Button>} />
          <div className="divide-y">
            {isLoading && Array.from({ length: 4 }).map((_, i) => <div key={i} className="px-5 py-3"><Skeleton className="h-5 w-2/3" /></div>)}
            {d && d.attention.length === 0 && <div className="py-12"><EmptyState icon={<Boxes className="size-5" />} title={t(D.allGood)} description={t(D.noLow)} /></div>}
            {d?.attention.map((a) => (
              <Link key={a.id} to={`/stock?q=${encodeURIComponent(a.sku)}`} className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-muted/40">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{a.productName}{a.variantName && <span className="text-muted-foreground"> — {a.variantName}</span>}</div>
                  <div className="num text-xs text-muted-foreground">{t(D.minimumX(a.sku, qty(a.minStock)))}</div>
                </div>
                <Badge tone={a.onHand <= 0 ? 'red' : 'amber'} className="num">{a.onHand <= 0 ? t(D.out) : t(D.leftX(qty(a.onHand)))}</Badge>
              </Link>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title={t(D.quickActions)} />
          <div className="grid gap-2 p-4">
            {[
              { to: '/purchases/new', label: t(D.qaPurchase), perm: 'purchases.create', icon: ShoppingBasket },
              { to: '/stock/adjust', label: t(D.qaAdjust), perm: 'stock.adjust', icon: Boxes },
              { to: '/transfers/new', label: t(D.qaTransfer), perm: 'transfers.create', icon: ArrowLeftRight },
              { to: '/supplier-payments?new=1', label: t(D.qaPay), perm: 'suppliers.pay', icon: HandCoins },
            ].filter((x) => can(x.perm)).map((x) => (
              <Link key={x.to} to={x.to} className="group flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors hover:border-primary/40 hover:bg-secondary/50">
                <span className="flex size-8 items-center justify-center rounded-md bg-secondary text-primary"><x.icon className="size-4" /></span>
                <span className="flex-1 font-medium">{x.label}</span>
                <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}
