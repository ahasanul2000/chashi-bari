import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { HandCoins, MapPin, Pencil, Phone, ShoppingBasket, Trash2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { del, errMsg, get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useInvalidate } from '@/lib/queries';
import type { LedgerRow, Purchase, Supplier, SupplierPayment } from '@/lib/types';
import { cn, date, money } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, Skeleton } from '@/components/ui/core';
import { LineTabs, useConfirm } from '@/components/ui/overlay';
import { DataTable, useListState, useServerList, type Column } from '@/components/data-table';
import { Code, DocStatus, Muted, StatCard } from '@/components/common';
import { SupplierDialog } from './Suppliers';
import { PaymentDialog, PaymentsTable } from './SupplierPayments';
import { PurchaseSheet } from './Purchases';

export default function SupplierDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const confirm = useConfirm();
  const invalidate = useInvalidate();
  const [sp, setSp] = useSearchParams();
  const showBal = can('suppliers.balance');
  const tab = sp.get('tab') ?? (showBal ? 'ledger' : 'purchases');
  const [edit, setEdit] = useState(false);
  const [pay, setPay] = useState(false);
  const { data: s, isLoading } = useQuery({ queryKey: ['/suppliers', Number(id)], queryFn: () => get<Supplier>(`/suppliers/${id}`) });

  const remove = async () => {
    if (!(await confirm({ title: `${s?.name} মুছবেন?`, description: 'কেনা বা পরিশোধের হিসাব থাকলে মোছা যাবে না — তখন বন্ধ করে দিন।', tone: 'danger', confirmText: 'মুছুন' }))) return;
    try { await del(`/suppliers/${id}`); await invalidate('/suppliers'); toast.success('মুছে ফেলা হয়েছে'); nav('/suppliers'); } catch (e) { toast.error(errMsg(e)); }
  };

  if (isLoading || !s) return <div className="space-y-4"><Skeleton className="h-12 w-72" /><div className="grid gap-4 sm:grid-cols-3"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div></div>;

  return (
    <>
      <PageHeader back="/suppliers" title={s.name} badge={<><Badge tone="outline" className="num">{s.code}</Badge>{!s.active && <Badge>বন্ধ</Badge>}</>}
        description={<span className="flex flex-wrap gap-x-4 gap-y-1">
          {s.company && <span>{s.company}</span>}
          {s.phone && <a href={`tel:${s.phone}`} className="num inline-flex items-center gap-1 hover:text-foreground"><Phone className="size-3.5" />{s.phone}</a>}
          {s.address && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{s.address}</span>}
        </span>}
        actions={<>
          {can('suppliers.delete') && <Button variant="ghost" size="icon" onClick={remove} aria-label="মুছুন"><Trash2 className="text-destructive" /></Button>}
          {can('suppliers.edit') && <Button variant="outline" onClick={() => setEdit(true)}><Pencil />সম্পাদনা</Button>}
          {can('purchases.create') && <Button variant="outline" asChild><Link to={`/purchases/new?supplierId=${s.id}`}><ShoppingBasket />নতুন কেনা</Link></Button>}
          {showBal && can('suppliers.pay') && <Button onClick={() => setPay(true)}><HandCoins />টাকা দিন</Button>}
        </>} />

      {showBal && (
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <StatCard label="মোট কেনা" value={money(s.totalPurchased)} icon={ShoppingBasket} hint={s.lastPurchase ? `শেষ কেনা ${date(s.lastPurchase)}` : 'এখনো কেনা হয়নি'} />
          <StatCard label="মোট দেওয়া" value={money(s.totalPaid)} icon={Wallet} />
          <StatCard label={(s.due ?? 0) < 0 ? 'অগ্রিম দেওয়া আছে' : 'বাকি'} value={money(Math.abs(s.due ?? 0))} icon={HandCoins} tone={(s.due ?? 0) > 0 ? 'danger' : 'default'} hint={s.openingDue ? `শুরুর বাকি ${money(s.openingDue)} সহ` : undefined} />
        </div>
      )}

      <div className="mb-4">
        <LineTabs value={tab} onChange={(v) => setSp({ tab: v }, { replace: true })} items={[
          ...(showBal ? [{ value: 'ledger', label: 'খতিয়ান' }] : []),
          { value: 'purchases', label: 'কেনা' },
          ...(showBal ? [{ value: 'payments', label: 'পরিশোধ' }] : []),
        ]} />
      </div>
      {tab === 'ledger' && showBal && <Ledger id={s.id} />}
      {tab === 'purchases' && <SupplierPurchases id={s.id} />}
      {tab === 'payments' && showBal && <SupplierPaymentsTab id={s.id} />}
      {s.items && <p className="mt-6 text-sm text-muted-foreground"><b className="font-medium text-foreground">কী দেয়:</b> {s.items}</p>}
      {s.notes && <p className="mt-2 text-sm text-muted-foreground"><b className="font-medium text-foreground">নোট:</b> {s.notes}</p>}

      <SupplierDialog open={edit} onOpenChange={setEdit} supplier={s} />
      <PaymentDialog open={pay} onOpenChange={setPay} supplierId={s.id} />
    </>
  );
}

function Ledger({ id }: { id: number }) {
  const { data, isLoading } = useQuery({ queryKey: ['/suppliers', id, 'ledger'], queryFn: () => get<{ rows: LedgerRow[]; due: number }>(`/suppliers/${id}/ledger`) });
  const [open, setOpen] = useState<number | null>(null);
  const rows = [...(data?.rows ?? [])].reverse(); // নতুনটা উপরে
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-[13px] text-muted-foreground">
            <tr className="[&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium"><th className="text-left">তারিখ</th><th className="text-left">বিবরণ</th><th className="text-right">কেনা (+)</th><th className="text-right">দেওয়া (−)</th><th className="text-right">বাকি</th></tr>
          </thead>
          <tbody>
            {isLoading && Array.from({ length: 4 }).map((_, i) => <tr key={i} className="border-t"><td colSpan={5} className="px-4 py-3"><Skeleton className="h-4" /></td></tr>)}
            {rows.map((r, i) => (
              <tr key={i} className={cn('border-t', r.kind === 'purchase' && 'cursor-pointer hover:bg-muted/40', r.kind === 'opening' && 'bg-muted/30')} onClick={() => r.kind === 'purchase' && r.id && setOpen(r.id)}>
                <td className="whitespace-nowrap px-4 py-2.5">{r.date ? date(r.date) : <Muted>শুরু</Muted>}</td>
                <td className="px-4 py-2.5">
                  {r.kind === 'opening' ? <Muted>শুরুর বাকি</Muted> : <span className="flex items-center gap-2">
                    <Badge tone={r.kind === 'purchase' ? 'blue' : 'green'}>{r.kind === 'purchase' ? 'কেনা' : 'পরিশোধ'}</Badge><Code>{r.code}</Code>{r.note && <Muted>{r.note}</Muted>}
                  </span>}
                </td>
                <td className="num px-4 py-2.5 text-right">{r.debit ? money(r.debit) : ''}</td>
                <td className="num px-4 py-2.5 text-right text-emerald-600 dark:text-emerald-400">{r.credit ? money(r.credit) : ''}</td>
                <td className={cn('num px-4 py-2.5 text-right font-medium', r.balance > 0 && 'text-destructive')}>{money(r.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PurchaseSheet id={open} onClose={() => setOpen(null)} />
    </Card>
  );
}

function SupplierPurchases({ id }: { id: number }) {
  const { can } = useAuth();
  const [open, setOpen] = useState<number | null>(null);
  const state = useListState({ prefix: 'p', defaultSort: 'date:desc' });
  const { data, isLoading, isFetching, error } = useServerList<Purchase>('/purchases', state, { supplierId: id });
  const columns: Column<Purchase>[] = [
    { id: 'code', header: 'নম্বর', fixed: true, cell: (p) => <Code>{p.code}</Code> },
    { id: 'date', header: 'তারিখ', sortKey: 'date', cell: (p) => date(p.date) },
    { id: 'warehouse', header: 'গুদাম', cell: (p) => p.warehouse.name },
    { id: 'total', header: 'মোট', sortKey: 'total', align: 'right', cell: (p) => money(p.total) },
    ...(can('suppliers.balance') ? [{ id: 'due', header: 'বাকি', align: 'right' as const, cell: (p: Purchase) => p.status === 'cancelled' ? '—' : (p.due ?? 0) > 0 ? <span className="text-destructive">{money(p.due)}</span> : <Badge tone="green">পরিশোধ</Badge> }] : []),
    { id: 'status', header: 'অবস্থা', cell: (p) => <DocStatus status={p.status} /> },
  ];
  return (<>
    <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error} getRowId={(p) => p.id} onRowClick={(p) => setOpen(p.id)} />
    <PurchaseSheet id={open} onClose={() => setOpen(null)} />
  </>);
}

function SupplierPaymentsTab({ id }: { id: number }) {
  const state = useListState({ prefix: 'pay', defaultSort: 'date:desc' });
  const { data, isLoading, isFetching, error } = useServerList<SupplierPayment>('/supplier-payments', state, { supplierId: id });
  return <PaymentsTable state={state} data={data} loading={isLoading} fetching={isFetching} error={error} hideSupplier />;
}
