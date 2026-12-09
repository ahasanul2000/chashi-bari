import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Ban, CheckCircle2, Globe, HandCoins, MapPin, Pencil, Phone, ShoppingBag, Store, Undo2, Wallet } from 'lucide-react';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Customer, CustomerPaymentRow, Order } from '@/lib/types';
import { cn, date, money } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardHeader, Skeleton } from '@/components/ui/core';
import { LineTabs } from '@/components/ui/overlay';
import { DataTable, EmptyState, useListState, useServerList, type Column } from '@/components/data-table';
import { Code, Muted, StatCard } from '@/components/common';
import { ChannelBadge, OrderStatusBadge } from '@/components/sales';
import { CustomerDialog } from '../Customers';
import { CustomerPaymentDialog, CustomerPaymentsTable, KindBadge, useLedger } from './shared';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { SA } from '@/i18n/sales';
import { SH } from '@/i18n/shop';

export default function CustomerDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can, canAny } = useAuth();
  const [sp, setSp] = useSearchParams();
  const showBal = can('customers.balance');
  const tab = sp.get('tab') ?? 'orders';
  const [edit, setEdit] = useState(false);
  const [pay, setPay] = useState<'receive' | 'refund' | null>(null);
  const { data: c, isLoading, error } = useQuery({ queryKey: ['/customers', Number(id)], queryFn: () => get<Customer>(`/customers/${id}`) });

  if (error) return <EmptyState title={t(SH.customerNotFound)} action={<Button variant="outline" asChild><Link to="/customers">{t(C.back)}</Link></Button>} />;
  if (isLoading || !c) return <div className="space-y-4"><Skeleton className="h-12 w-72" /><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div></div>;

  const st = c.stats;
  const due = st?.due ?? null;
  const canPay = showBal && can('customers.pay');

  return (
    <>
      <PageHeader back="/customers" title={c.name}
        badge={<>
          <Badge tone="outline" className="num">{c.code}</Badge>
          {c.customerType && <Badge tone="blue">{c.customerType.label}</Badge>}
          {c.blacklisted && <Badge tone="red"><Ban />{t(SA.blacklisted)}</Badge>}
          {st?.risky && <Badge tone="amber" title={t(SA.riskHint(st.returned))}><AlertTriangle />{t(SA.risky)}</Badge>}
        </>}
        description={<span className="flex flex-wrap gap-x-4 gap-y-1">
          {c.phone && (c.phone.includes('•') ? <span className="num inline-flex items-center gap-1"><Phone className="size-3.5" />{c.phone}</span>
            : <a href={`tel:${c.phone}`} className="num inline-flex items-center gap-1 hover:text-foreground"><Phone className="size-3.5" />{c.phone}</a>)}
          {(c.address || c.district) && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{[c.address, c.district].filter(Boolean).join(', ')}</span>}
          {c.source && <span>{t(SH.cameFromX(c.source.label))}</span>}
        </span>}
        actions={<>
          {can('customers.edit') && <Button variant="outline" onClick={() => setEdit(true)}><Pencil />{t(C.edit)}</Button>}
          {can('orders.create') && <Button variant="outline" asChild><Link to={`/orders/new?phone=${encodeURIComponent(c.phone && !c.phone.includes('•') ? c.phone : '')}&customerId=${c.id}`}><Globe />{t(SH.newOnlineOrder)}</Link></Button>}
          {canAny('pos.sell', 'wholesale.sell') && <Button variant="outline" asChild><Link to={`/pos?customerId=${c.id}`}><Store />{t(SH.newSale)}</Link></Button>}
          {canPay && due != null && due < 0 && <Button variant="outline" onClick={() => setPay('refund')}><Undo2 />{t(SH.refundCredit)}</Button>}
          {canPay && <Button onClick={() => setPay('receive')}><HandCoins />{t(SH.receiveTitle)}</Button>}
        </>} />

      <div className={cn('mb-6 grid grid-cols-2 gap-3 sm:gap-4', due != null ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
        <StatCard label={t(SH.statOrders)} value={st?.orders ?? 0} icon={ShoppingBag}
          hint={st?.lastOrder ? t(SH.lastOrderX(date(st.lastOrder))) : t(SH.noOrderYet)} />
        <StatCard label={t(SH.statDelivered)} value={st?.delivered ?? 0} icon={CheckCircle2}
          hint={t(SH.returnedCancelled(st?.returned ?? 0, st?.cancelled ?? 0, st?.returnRate ?? 0))} tone={st?.risky ? 'warn' : 'default'} />
        <StatCard label={t(SH.statSpent)} value={money(st?.spent ?? 0)} icon={Wallet} />
        {due != null && (
          <StatCard label={due < 0 ? t(SH.creditLabel) : t(SH.totalDue)} value={money(Math.abs(due))} icon={HandCoins} tone={due > 0 ? 'danger' : 'default'}
            hint={t(SH.limitX(c.creditLimit != null ? money(c.creditLimit) : t(SH.noLimit)))} />
        )}
      </div>

      <div className="mb-4">
        <LineTabs value={tab} onChange={(v) => setSp({ tab: v }, { replace: true })} items={[
          { value: 'orders', label: t(SH.tabOrders), count: st?.orders },
          ...(showBal ? [{ value: 'ledger', label: t(SH.tabLedger) }, { value: 'payments', label: t(SH.tabPayments) }] : []),
        ]} />
      </div>
      {tab === 'orders' && <CustomerOrders id={c.id} onOpen={(o) => nav(o.channel === 'online' ? `/orders?open=${o.id}` : `/sales?open=${o.id}`)} />}
      {tab === 'ledger' && showBal && <Ledger id={c.id} onOpen={(oid) => nav(`/sales?open=${oid}`)} />}
      {tab === 'payments' && showBal && <PaymentsTab id={c.id} />}
      {c.notes && <p className="mt-6 text-sm text-muted-foreground"><b className="font-medium text-foreground">{t(SH.noteColon)}</b> {c.notes}</p>}

      <CustomerDialog value={edit ? c : null} onClose={() => setEdit(false)} onDeleted={() => nav('/customers')} />
      <CustomerPaymentDialog open={!!pay} onOpenChange={(o) => !o && setPay(null)} customer={c} kind={pay ?? 'receive'} />
    </>
  );
}

function CustomerOrders({ id, onOpen }: { id: number; onOpen: (o: Order) => void }) {
  const state = useListState({ prefix: 'o', defaultSort: 'date:desc' });
  const { data, isLoading, isFetching, error } = useServerList<Order>('/orders', state, { customerId: id });
  const columns: Column<Order>[] = [
    { id: 'code', header: t(C.number), fixed: true, cell: (o) => <Code>{o.code}</Code> },
    { id: 'date', header: t(C.date), sortKey: 'date', cell: (o) => <span className="whitespace-nowrap">{date(o.date)}</span> },
    { id: 'channel', header: t(SH.channel), cell: (o) => <ChannelBadge channel={o.channel} /> },
    { id: 'items', header: t(C.products), align: 'right', cell: (o) => <Muted>{t(SH.itemsCount(o.itemCount ?? 0))}</Muted> },
    { id: 'total', header: t(C.total), sortKey: 'total', align: 'right', cell: (o) => <span className={cn('font-medium', o.status === 'cancelled' && 'text-muted-foreground line-through')}>{money(o.finalTotal ?? o.total)}</span> },
    { id: 'paid', header: t(SA.paid), align: 'right', cell: (o) => money(o.paid) },
    { id: 'due', header: t(SA.due), align: 'right', cell: (o) => o.channel !== 'online' && o.status === 'completed' && o.due > 0 ? <span className="font-medium text-destructive">{money(o.due)}</span> : <Muted>—</Muted> },
    { id: 'status', header: t(C.status), cell: (o) => <OrderStatusBadge status={o.status} /> },
  ];
  return <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
    getRowId={(o) => o.id} onRowClick={onOpen} rowClassName={(o) => (o.status === 'cancelled' ? 'opacity-60' : undefined)}
    empty={<EmptyState title={t(SH.noOrderYet)} />} />;
}

function Ledger({ id, onOpen }: { id: number; onOpen: (orderId: number) => void }) {
  const { data, isLoading } = useLedger(id);
  const rows = data?.rows ?? [];
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="bg-muted/60 text-[13px] text-muted-foreground">
              <tr className="[&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium"><th className="text-left">{t(C.date)}</th><th className="text-left">{t(SH.description)}</th><th className="text-right">{t(SH.salePlus)}</th><th className="text-right">{t(SH.paidMinus)}</th><th className="text-right">{t(SH.balance)}</th></tr>
            </thead>
            <tbody>
              {isLoading && Array.from({ length: 4 }).map((_, i) => <tr key={i} className="border-t"><td colSpan={5} className="px-4 py-3"><Skeleton className="h-4" /></td></tr>)}
              {!isLoading && !rows.length && <tr><td colSpan={5}><EmptyState title={t(SH.ledgerEmpty)} description={t(SH.ledgerEmptyHint)} /></td></tr>}
              {rows.map((r) => {
                const oid = r.kind === 'sale' ? r.id : r.orderId;
                return (
                  <tr key={`${r.kind}-${r.id}`} className={cn('border-t', oid && 'cursor-pointer hover:bg-muted/40')} onClick={() => oid && onOpen(oid)}>
                    <td className="whitespace-nowrap px-4 py-2.5">{date(r.date)}</td>
                    <td className="px-4 py-2.5">
                      <span className="flex flex-wrap items-center gap-2">
                        {r.kind === 'sale' ? <Badge tone="blue">{t(SH.sale)}</Badge> : <KindBadge kind={r.kind} />}
                        <Code>{r.code}</Code>
                        {r.note && <Muted>{r.kind === 'sale' ? (r.note === 'wholesale' ? t(SA.chWholesale) : r.note === 'pos' ? t(SA.chPos) : r.note) : r.note}</Muted>}
                      </span>
                    </td>
                    <td className="num px-4 py-2.5 text-right">{r.debit ? money(r.debit) : ''}</td>
                    <td className="num px-4 py-2.5 text-right text-emerald-600 dark:text-emerald-400">{r.credit ? money(r.credit) : ''}</td>
                    <td className={cn('num px-4 py-2.5 text-right font-medium', r.balance > 0 && 'text-destructive', r.balance < 0 && 'text-emerald-600 dark:text-emerald-400')}>{money(r.balance)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <Card className="self-start">
        <CardHeader title={t(SH.openInvoices)} description={data ? t(SH.openInvoicesDesc(data.open.length)) : undefined} />
        {isLoading ? <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
          : !data?.open.length ? <p className="px-5 py-6 text-center text-sm text-muted-foreground">{t(SH.noOpenInvoices)}</p> : (
            <div className="divide-y">
              {data.open.map((i) => (
                <button key={i.id} type="button" onClick={() => onOpen(i.id)} className="flex w-full items-center gap-3 px-5 py-2.5 text-left text-sm hover:bg-muted/40">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2"><Code>{i.code}</Code><Muted>{date(i.date)}</Muted></div>
                    <div className={cn('mt-0.5 text-xs', i.age > 30 ? 'text-destructive' : 'text-muted-foreground')}>{t(SH.ageDays(i.age))} · {t(SH.ofTotal(money(i.total)))}</div>
                  </div>
                  <span className="num font-semibold text-destructive">{money(i.due)}</span>
                </button>
              ))}
            </div>
          )}
      </Card>
    </div>
  );
}

function PaymentsTab({ id }: { id: number }) {
  const state = useListState({ prefix: 'pay', defaultSort: 'date:desc' });
  const { data, isLoading, isFetching, error } = useServerList<CustomerPaymentRow>('/customer-payments', state, { customerId: id });
  return <CustomerPaymentsTable state={state} data={data} loading={isLoading} fetching={isFetching} error={error} hideCustomer extra={{ customerId: id }} />;
}
