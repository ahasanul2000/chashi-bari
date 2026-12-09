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
    { id: 'code', header: 'কোড', sortKey: 'code', fixed: true, cell: (p) => <Code>{p.code}</Code>, csv: (p) => p.code, className: 'w-24' },
    {
      id: 'name', header: 'পণ্য', sortKey: 'name', fixed: true, csv: (p) => p.name,
      cell: (p) => (
        <div className="min-w-48">
          <div className="font-medium">{p.name}</div>
          <Muted>{p.variants.length > 1 ? `${p.variants.length}টা size: ${p.variants.map((v) => v.name || v.sku).join(', ')}` : p.variants[0]?.sku}</Muted>
        </div>
      ),
    },
    { id: 'category', header: 'Category', sortKey: 'category', cell: (p) => p.category?.label ?? <Muted>—</Muted>, csv: (p) => p.category?.label },
    { id: 'price', header: 'বিক্রয় মূল্য', align: 'right', cell: priceRange, csv: (p) => p.variants.map((v) => v.sellPrice).join(' / ') },
    ...(showCost ? [{
      id: 'cost', header: 'গড় খরচ', align: 'right' as const, defaultHidden: true,
      cell: (p: Product) => p.variants.length === 1 ? money(p.variants[0].avgCost) : <Muted>{p.variants.length}টা</Muted>,
      csv: (p: Product) => p.variants.map((v) => v.avgCost).join(' / '),
    }, {
      id: 'value', header: 'stock মূল্য', align: 'right' as const,
      cell: (p: Product) => money(p.variants.reduce((s, v) => s + (v.stockValue ?? 0), 0)),
      csv: (p: Product) => p.variants.reduce((s, v) => s + (v.stockValue ?? 0), 0),
    }] : []),
    {
      id: 'stock', header: 'Stock', align: 'right', csv: (p) => p.totalOnHand,
      cell: (p) => <Badge tone={p.totalOnHand <= 0 ? 'red' : p.lowStock ? 'amber' : 'green'} className="num">{qty(p.totalOnHand)}{p.unit ? ` ${p.unit.label}` : ''}</Badge>,
    },
    { id: 'supplier', header: 'Supplier', defaultHidden: true, cell: (p) => p.supplier?.name ?? <Muted>—</Muted>, csv: (p) => p.supplier?.name },
    { id: 'active', header: 'অবস্থা', cell: (p) => p.active ? <Badge tone="green">চালু</Badge> : <Badge>বন্ধ</Badge>, csv: (p) => (p.active ? 'চালু' : 'বন্ধ') },
    { id: 'updatedAt', header: 'হালনাগাদ', sortKey: 'updatedAt', defaultHidden: true, cell: (p) => <Muted>{date(p.updatedAt)}</Muted> },
  ];

  return (
    <>
      <PageHeader title="পণ্য" description="সব পণ্য, তাদের size/variant, দাম আর stock"
        actions={<Can perm="products.create"><Button asChild><Link to="/products/new"><Plus />নতুন পণ্য</Link></Button></Can>} />
      <DataTable
        columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(p) => p.id} onRowClick={(p) => nav(`/products/${p.id}`)} storageKey="products"
        exportCsv={{ filename: 'products.csv', fetchAll: () => fetchAllPages<Product>('/products', { ...state.params }) }}
        rowClassName={(p) => (p.active ? undefined : 'opacity-60')}
        toolbar={
          <TableToolbar state={state} searchPlaceholder="নাম, কোড, SKU বা barcode…" filters={<>
            <FilterSelect state={state} name="categoryId" placeholder="সব category" options={categories.options} />
            <FilterSelect state={state} name="active" placeholder="চালু ও বন্ধ" options={[{ value: 'true', label: 'শুধু চালু' }, { value: 'false', label: 'শুধু বন্ধ' }]} />
          </>} />
        }
      />
    </>
  );
}
