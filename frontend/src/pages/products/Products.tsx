import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useLookups } from '@/lib/queries';
import type { Product } from '@/lib/types';
import { date, money, qty } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Badge, Button } from '@/components/ui/core';
import { DataTable, FilterSelect, TableToolbar, fetchAllPages, useListState, useServerList, type Column } from '@/components/data-table';
import { Code, Muted } from '@/components/common';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { P } from '@/i18n/stock';

const priceRange = (p: Product) => {
  const prices = p.variants.map((v) => v.sellPrice);
  if (!prices.length) return '—';
  const lo = Math.min(...prices), hi = Math.max(...prices);
  return lo === hi ? money(lo) : `${money(lo)} – ${money(hi).replace('৳ ', '')}`;
};

export default function Products() {
  const { can } = useAuth();
  const nav = useNavigate();
  const state = useListState({ defaultSort: 'code:asc', filterKeys: ['categoryId', 'active'] });
  const { data, isLoading, isFetching, error } = useServerList<Product>('/products', state);
  const categories = useLookups('category');
  const showCost = can('products.cost');

  const columns: Column<Product>[] = [
    { id: 'code', header: t(C.code), sortKey: 'code', fixed: true, cell: (p) => <Code>{p.code}</Code>, csv: (p) => p.code, className: 'w-24' },
    {
      id: 'name', header: t(C.product), sortKey: 'name', fixed: true, csv: (p) => p.name,
      cell: (p) => (
        <div className="min-w-48">
          <div className="font-medium">{p.name}</div>
          <Muted>{p.variants.length > 1 ? t(P.sizesList(p.variants.length, p.variants.map((v) => v.name || v.sku).join(', '))) : p.variants[0]?.sku}</Muted>
        </div>
      ),
    },
    { id: 'category', header: 'Category', sortKey: 'category', cell: (p) => p.category?.label ?? <Muted>—</Muted>, csv: (p) => p.category?.label },
    { id: 'price', header: t(P.sellPrice), align: 'right', cell: priceRange, csv: (p) => p.variants.map((v) => v.sellPrice).join(' / ') },
    ...(showCost ? [{
      id: 'cost', header: t(P.avgCost), align: 'right' as const, defaultHidden: true,
      cell: (p: Product) => p.variants.length === 1 ? money(p.variants[0].avgCost) : <Muted>{t(P.countOnly(p.variants.length))}</Muted>,
      csv: (p: Product) => p.variants.map((v) => v.avgCost).join(' / '),
    }, {
      id: 'value', header: t(P.stockValue), align: 'right' as const,
      cell: (p: Product) => money(p.variants.reduce((s, v) => s + (v.stockValue ?? 0), 0)),
      csv: (p: Product) => p.variants.reduce((s, v) => s + (v.stockValue ?? 0), 0),
    }] : []),
    {
      id: 'stock', header: 'Stock', align: 'right', csv: (p) => p.totalOnHand,
      cell: (p) => <Badge tone={p.totalOnHand <= 0 ? 'red' : p.lowStock ? 'amber' : 'green'} className="num">{qty(p.totalOnHand)}{p.unit ? ` ${p.unit.label}` : ''}</Badge>,
    },
    { id: 'supplier', header: 'Supplier', defaultHidden: true, cell: (p) => p.supplier?.name ?? <Muted>—</Muted>, csv: (p) => p.supplier?.name },
    { id: 'active', header: t(C.status), cell: (p) => p.active ? <Badge tone="green">{t(C.active)}</Badge> : <Badge>{t(C.inactive)}</Badge>, csv: (p) => t(p.active ? C.active : C.inactive) },
    { id: 'updatedAt', header: t(P.updated), sortKey: 'updatedAt', defaultHidden: true, cell: (p) => <Muted>{date(p.updatedAt)}</Muted> },
  ];

  return (
    <>
      <PageHeader title={t(P.title)} description={t(P.description)}
        actions={<Can perm="products.create"><Button asChild><Link to="/products/new"><Plus />{t(P.newProduct)}</Link></Button></Can>} />
      <DataTable
        columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(p) => p.id} onRowClick={(p) => nav(`/products/${p.id}`)} storageKey="products"
        exportCsv={{ filename: 'products.csv', fetchAll: () => fetchAllPages<Product>('/products', { ...state.params }) }}
        rowClassName={(p) => (p.active ? undefined : 'opacity-60')}
        toolbar={
          <TableToolbar state={state} searchPlaceholder={t(P.searchPlaceholder)} filters={<>
            <FilterSelect state={state} name="categoryId" placeholder={t(C.allCategories)} options={categories.options} />
            <FilterSelect state={state} name="active" placeholder={t(C.activeAndInactive)} options={[{ value: 'true', label: t(C.onlyActive) }, { value: 'false', label: t(C.onlyInactive) }]} />
          </>} />
        }
      />
    </>
  );
}
