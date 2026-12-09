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
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { SU } from '@/i18n/purchasing';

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
    if (!(await confirm({ title: t(SU.deleteTitle(s?.name ?? '')), description: t(SU.deleteDesc), tone: 'danger', confirmText: t(C.delete) }))) return;
    try { await del(`/suppliers/${id}`); await invalidate('/suppliers'); toast.success(t(SU.deleted)); nav('/suppliers'); } catch (e) { toast.error(errMsg(e)); }
  };

  if (isLoading || !s) return <div className="space-y-4"><Skeleton className="h-12 w-72" /><div className="grid gap-4 sm:grid-cols-3"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div></div>;

  return (
    <>
      <PageHeader back="/suppliers" title={s.name} badge={<><Badge tone="outline" className="num">{s.code}</Badge>{!s.active && <Badge>{t(C.inactive)}</Badge>}</>}
        description={<span className="flex flex-wrap gap-x-4 gap-y-1">
          {s.company && <span>{s.company}</span>}
          {s.phone && <a href={`tel:${s.phone}`} className="num inline-flex items-center gap-1 hover:text-foreground"><Phone className="size-3.5" />{s.phone}</a>}
          {s.address && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{s.address}</span>}
        </span>}
        actions={<>
          {can('suppliers.delete') && <Button variant="ghost" size="icon" onClick={remove} aria-label={t(C.delete)}><Trash2 className="text-destructive" /></Button>}
          {can('suppliers.edit') && <Button variant="outline" onClick={() => setEdit(true)}><Pencil />{t(C.edit)}</Button>}
          {can('purchases.create') && <Button variant="outline" asChild><Link to={`/purchases/new?supplierId=${s.id}`}><ShoppingBasket />{t(SU.newPurchase)}</Link></Button>}
          {showBal && can('suppliers.pay') && <Button onClick={() => setPay(true)}><HandCoins />{t(SU.pay)}</Button>}
        </>} />

      {showBal && (
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <StatCard label={t(SU.totalPurchased)} value={money(s.totalPurchased)} icon={ShoppingBasket} hint={s.lastPurchase ? t(SU.lastPurchaseX(date(s.lastPurchase))) : t(SU.noPurchaseYet)} />
          <StatCard label={t(SU.totalPaid)} value={money(s.totalPaid)} icon={Wallet} />
          <StatCard label={(s.due ?? 0) < 0 ? t(SU.advancePaid) : t(SU.due)} value={money(Math.abs(s.due ?? 0))} icon={HandCoins} tone={(s.due ?? 0) > 0 ? 'danger' : 'default'} hint={s.openingDue ? t(SU.inclOpeningX(money(s.openingDue))) : undefined} />
        </div>
      )}

      <div className="mb-4">
        <LineTabs value={tab} onChange={(v) => setSp({ tab: v }, { replace: true })} items={[
          ...(showBal ? [{ value: 'ledger', label: t(SU.ledger) }] : []),
          { value: 'purchases', label: t(SU.purchases) },
          ...(showBal ? [{ value: 'payments', label: t(SU.payments) }] : []),
        ]} />
      </div>
      {tab === 'ledger' && showBal && <Ledger id={s.id} />}
      {tab === 'purchases' && <SupplierPurchases id={s.id} />}
      {tab === 'payments' && showBal && <SupplierPaymentsTab id={s.id} />}
      {s.items && <p className="mt-6 text-sm text-muted-foreground"><b className="font-medium text-foreground">{t(SU.suppliesColon)}</b> {s.items}</p>}
      {s.notes && <p className="mt-2 text-sm text-muted-foreground"><b className="font-medium text-foreground">{t(SU.noteColon)}</b> {s.notes}</p>}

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
            <tr className="[&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium"><th className="text-left">{t(C.date)}</th><th className="text-left">{t(SU.description)}</th><th className="text-right">{t(SU.purchasePlus)}</th><th className="text-right">{t(SU.paidMinus)}</th><th className="text-right">{t(SU.due)}</th></tr>
          </thead>
          <tbody>
            {isLoading && Array.from({ length: 4 }).map((_, i) => <tr key={i} className="border-t"><td colSpan={5} className="px-4 py-3"><Skeleton className="h-4" /></td></tr>)}
            {rows.map((r, i) => (
              <tr key={i} className={cn('border-t', r.kind === 'purchase' && 'cursor-pointer hover:bg-muted/40', r.kind === 'opening' && 'bg-muted/30')} onClick={() => r.kind === 'purchase' && r.id && setOpen(r.id)}>
                <td className="whitespace-nowrap px-4 py-2.5">{r.date ? date(r.date) : <Muted>{t(C.start)}</Muted>}</td>
                <td className="px-4 py-2.5">
                  {r.kind === 'opening' ? <Muted>{t(SU.openingBalance)}</Muted> : <span className="flex items-center gap-2">
                    <Badge tone={r.kind === 'purchase' ? 'blue' : 'green'}>{r.kind === 'purchase' ? t(SU.purchase) : t(SU.payment)}</Badge><Code>{r.code}</Code>{r.note && <Muted>{r.note}</Muted>}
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
    { id: 'code', header: t(C.number), fixed: true, cell: (p) => <Code>{p.code}</Code> },
    { id: 'date', header: t(C.date), sortKey: 'date', cell: (p) => date(p.date) },
    { id: 'warehouse', header: t(C.warehouse), cell: (p) => p.warehouse.name },
    { id: 'total', header: t(C.total), sortKey: 'total', align: 'right', cell: (p) => money(p.total) },
    ...(can('suppliers.balance') ? [{ id: 'due', header: t(SU.due), align: 'right' as const, cell: (p: Purchase) => p.status === 'cancelled' ? '—' : (p.due ?? 0) > 0 ? <span className="text-destructive">{money(p.due)}</span> : <Badge tone="green">{t(C.paid)}</Badge> }] : []),
    { id: 'status', header: t(C.status), cell: (p) => <DocStatus status={p.status} /> },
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
