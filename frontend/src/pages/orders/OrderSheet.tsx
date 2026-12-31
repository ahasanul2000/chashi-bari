import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowRight, Ban, CheckCircle2, Copy, Send, HandCoins, MoreHorizontal, Package, PackageCheck, Pencil, Phone, Printer, RotateCcw, Tag, Truck, Undo2, Warehouse, XCircle,
} from 'lucide-react';
import { get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction } from '@/lib/queries';
import { CourierAlertBanner, CourierLive, SendDialog, useApiCouriers } from './courier';
import type { CustomerPaymentRow, Order, OrderEvent } from '@/lib/types';
import { cn, date, dateTime, money, qty } from '@/lib/utils';
import { Badge, Button, Skeleton } from '@/components/ui/core';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Sheet, useConfirm } from '@/components/ui/overlay';
import { Code, InfoList, Muted, Totals } from '@/components/common';
import { ChannelBadge, OrderStatusBadge, Signed } from '@/components/sales';
import { CancelDialog, DeliverDialog, ORDER_INVALIDATE, PaymentDialog, ReceiveReturnDialog, ReturnDialog, ShipDialog } from './dialogs';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { SA } from '@/i18n/sales';
import { OR } from '@/i18n/orders';
import { CR } from '@/i18n/courier';
import { OrderSmsPanel } from '@/components/order-sms';

export const EDITABLE = ['pending', 'confirmed', 'packed'];
const CLOSED = ['delivered', 'partial', 'returned'];

/** ছাপার পাতা নতুন tab-এ */
export function openPrint(ids: number[], type: 'invoice' | 'label' = 'invoice') {
  if (!ids.length) return;
  const q = new URLSearchParams({ type, auto: '1' });
  if (ids.length > 1) q.set('ids', ids.join(','));
  window.open(`/print/order/${ids[0]}?${q}`, '_blank', 'noopener');
}

export function copyText(text: string, msg: string) {
  navigator.clipboard?.writeText(text).then(() => toast.success(msg), () => toast.error(t(C.genericError)));
}

type DialogKind = 'ship' | 'send' | 'deliver' | 'deliverPartial' | 'return' | 'receive' | 'cancel' | 'pay' | null;

export function OrderSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const [dlg, setDlg] = useState<DialogKind>(null);
  const { data: o, isLoading, error } = useQuery({ queryKey: ['/orders', id], queryFn: () => get<Order>(`/orders/${id}`), enabled: !!id });

  const confirmAct = useAction(() => post(`/orders/${id}/confirm`), { invalidate: ORDER_INVALIDATE, success: () => t(OR.confirmedToast(o?.code ?? '')) });
  const packAct = useAction(() => post(`/orders/${id}/pack`, {}), { invalidate: ORDER_INVALIDATE, success: () => t(OR.packedToast(o?.code ?? '')) });
  const voidAct = useAction(({ pid, reason }: { pid: number; reason: string }) => post(`/customer-payments/${pid}/void`, { reason }), { invalidate: ORDER_INVALIDATE, success: t(OR.voidedToast) });

  const apiCouriers = useApiCouriers();
  const process = can('orders.process');
  const canPay = can('customers.pay');
  const editable = !!o && EDITABLE.includes(o.status);
  const online = o?.channel === 'online';
  const returnPending = !!o && ['returned', 'partial'].includes(o.status) && !o.returnReceivedAt;
  const due = o ? Math.max(0, Math.round((o.total - o.paid) * 100) / 100) : 0;
  const payKinds: ('receive' | 'refund')[] = o ? [
    ...(editable && due > 0 ? ['receive' as const] : []),
    ...(o.paid > 0 && (editable || ['returned', 'cancelled'].includes(o.status)) ? ['refund' as const] : []),
  ] : [];

  // Courier API: অর্ডারে আগে থেকে বাছা courier-এর API থাকলে সেটা, নইলে মূল API courier
  const sendCourier = o && online && editable && !o.consignmentId && can('orders.courier')
    ? apiCouriers.list.find((c) => c.id === o.courier?.id) ?? (o.courier && !apiCouriers.list.some((c) => c.id === o.courier!.id) ? undefined : apiCouriers.list.find((c) => String(c.id) === apiCouriers.defaultId))
    : undefined;
  const primary: ReactNode[] = [];
  if (o && online && process) {
    if (o.status === 'pending') primary.push(<Button key="c" variant={sendCourier ? 'outline' : 'default'} onClick={() => confirmAct.mutate()} loading={confirmAct.isPending}><CheckCircle2 />{t(OR.confirm)}</Button>);
    if (o.status === 'confirmed') primary.push(<Button key="p" variant={sendCourier ? 'outline' : 'default'} onClick={() => packAct.mutate()} loading={packAct.isPending}><Package />{t(OR.pack)}</Button>);
    if (editable && !sendCourier) primary.push(<Button key="s" variant={o.status === 'packed' ? 'default' : 'outline'} onClick={() => setDlg('ship')}><Truck />{t(OR.ship)}</Button>);
  }
  if (o && sendCourier) primary.push(<Button key="api" onClick={() => setDlg('send')}><Send />{t(CR.sendTo(sendCourier.name))}</Button>);
  if (o && online && process) {
    if (o.status === 'shipped') {
      primary.push(<Button key="r" variant="outline" onClick={() => setDlg('return')}><Undo2 />{t(OR.markReturned)}</Button>);
      primary.push(<Button key="d" onClick={() => setDlg('deliver')}><PackageCheck />{t(OR.deliver)}</Button>);
    }
    if (returnPending) primary.push(<Button key="rr" onClick={() => setDlg('receive')}><Warehouse />{t(OR.receiveReturn)}</Button>);
  }
  const canEdit = online && editable && can('orders.edit');
  const canCancel = online && editable && can('orders.cancel');
  const showPay = online && canPay && payKinds.length > 0;

  return (
    <>
      <Sheet open={!!id} onOpenChange={(v) => !v && onClose()} width="max-w-2xl"
        title={o ? t(OR.orderX(o.code)) : t(OR.title)}
        description={o && <div className="flex flex-wrap items-center gap-2"><OrderStatusBadge status={o.status} /><ChannelBadge channel={o.channel} /><span className="num">{date(o.date)}</span>{returnPending && <Badge tone="amber">{t(OR.returnPendingBadge)}</Badge>}</div>}
        footer={o && <>
          <Menu>
            <MenuTrigger asChild><Button variant="ghost" className="mr-auto"><MoreHorizontal />{t(C.more)}</Button></MenuTrigger>
            <MenuContent align="start">
              {canEdit && <MenuItem asChild><Link to={`/orders/${o.id}/edit`}><Pencil />{t(OR.editOrder)}</Link></MenuItem>}
              {sendCourier && process && <MenuItem onSelect={() => setDlg('ship')}><Truck />{t(CR.manualShip)}</MenuItem>}
              {showPay && <MenuItem onSelect={() => setDlg('pay')}>{payKinds[0] === 'receive' ? <><HandCoins />{t(OR.takeAdvance)}</> : <><RotateCcw />{t(OR.refund)}</>}</MenuItem>}
              <MenuItem onSelect={() => openPrint([o.id], 'invoice')}><Printer />{t(OR.printInvoice)}</MenuItem>
              {online && <MenuItem onSelect={() => openPrint([o.id], 'label')}><Tag />{t(OR.printLabel)}</MenuItem>}
              {canCancel && <><MenuSeparator /><MenuItem danger onSelect={() => setDlg('cancel')}><XCircle />{t(OR.cancelOrder)}</MenuItem></>}
            </MenuContent>
          </Menu>
          {primary}
        </>}>
        {error ? <p className="py-12 text-center text-sm text-destructive">{t(OR.printError)}</p>
          : isLoading || !o ? <SheetSkeleton /> : (
            <div className="space-y-6">
              <CourierAlertBanner o={o} onDeliver={() => setDlg('deliverPartial')} />
              {o.status === 'cancelled' && o.cancelReason && <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm"><b>{t(OR.cancelReasonLabel)}</b> {o.cancelReason}</div>}
              <CustomerBlock o={o} />
              <ItemsTable o={o} />
              <div className="grid gap-6 sm:grid-cols-2">
                <div className="order-2 space-y-4 sm:order-1">
                  {o.note && <div className="rounded-lg bg-muted/60 px-3 py-2 text-sm"><div className="text-xs text-muted-foreground">{t(OR.orderNote)}</div><p className="mt-0.5 whitespace-pre-line">{o.note}</p></div>}
                </div>
                <div className="order-1 sm:order-2"><OrderTotals o={o} /></div>
              </div>
              {online && (o.courier || CLOSED.includes(o.status)) && <CourierBlock o={o} />}
              {o.profit !== undefined && <ProfitBlock o={o} />}
              {!!o.payments?.length && (
                <Section title={t(OR.payments)}>
                  <div className="divide-y rounded-lg border">
                    {o.payments.map((p) => <PaymentRow key={p.id} p={p} canVoid={canPay && !p.voidedAt} onVoid={async () => {
                      const r = await confirm({ title: t(OR.voidTitle(p.code)), description: t(OR.voidDesc(money(p.amount))), tone: 'danger', confirmText: t(OR.voidPayment), reason: { label: t(C.reason), placeholder: t(OR.voidReasonPh) } });
                      if (r) voidAct.mutate({ pid: p.id, reason: r.reason });
                    }} />)}
                  </div>
                </Section>
              )}
              {online && <OrderSmsPanel orderId={o.id} phone={o.customerPhone} customerName={o.customerName ?? o.customer?.name} />}
              {!!o.events?.length && <Timeline events={o.events} />}
            </div>
          )}
      </Sheet>
      {o && <>
        <ShipDialog order={o} open={dlg === 'ship'} onOpenChange={(v) => setDlg(v ? 'ship' : null)} />
        <DeliverDialog order={o} open={dlg === 'deliver' || dlg === 'deliverPartial'} partial={dlg === 'deliverPartial'} onOpenChange={(v) => setDlg(v ? dlg : null)} />
        <SendDialog order={o} open={dlg === 'send'} onOpenChange={(v) => setDlg(v ? 'send' : null)} preferredId={sendCourier ? String(sendCourier.id) : undefined} />
        <ReturnDialog order={o} open={dlg === 'return'} onOpenChange={(v) => setDlg(v ? 'return' : null)} />
        <ReceiveReturnDialog order={o} open={dlg === 'receive'} onOpenChange={(v) => setDlg(v ? 'receive' : null)} />
        <CancelDialog order={o} open={dlg === 'cancel'} onOpenChange={(v) => setDlg(v ? 'cancel' : null)} />
        <PaymentDialog order={o} kinds={payKinds} open={dlg === 'pay'} onOpenChange={(v) => setDlg(v ? 'pay' : null)} />
      </>}
    </>
  );
}

function SheetSkeleton() {
  return <div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-40" /><div className="grid gap-4 sm:grid-cols-2"><div /><Skeleton className="h-32" /></div><Skeleton className="h-24" /></div>;
}

function Section({ title, children, action }: { title: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2"><h4 className="text-sm font-semibold">{title}</h4>{action}</div>
      {children}
    </section>
  );
}

function CustomerBlock({ o }: { o: Order }) {
  const phone = o.customerPhone;
  return (
    <div className="rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold">{o.customerName ?? o.customer?.name ?? t(OR.walkIn)}</span>
            {o.customer?.blacklisted && <Badge tone="red"><Ban />{t(SA.blacklisted)}</Badge>}
            {o.customer && <Link to={`/customers/${o.customer.id}`} className="num text-xs text-muted-foreground hover:text-primary hover:underline">{o.customer.code}</Link>}
          </div>
          {phone && (
            <div className="mt-1 flex items-center gap-1">
              <a href={`tel:${phone}`} className="num inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline" aria-label={`${t(OR.call)} ${phone}`}><Phone className="size-3.5" />{phone}</a>
              <Button variant="ghost" size="icon-sm" className="size-7" onClick={() => copyText(phone, t(OR.phoneCopied))} aria-label={t(OR.copyPhone)}><Copy className="size-3.5" /></Button>
            </div>
          )}
        </div>
      </div>
      {(o.address || o.district) && <p className="mt-2 whitespace-pre-line text-sm">{o.address}{o.district && <span className="text-muted-foreground">{o.address ? ', ' : ''}{o.district}</span>}</p>}
      <div className="mt-3 border-t pt-3">
        <InfoList cols={3} items={[
          { label: t(OR.source), value: o.source?.label },
          { label: t(OR.zone), value: o.zone?.name },
          { label: t(C.warehouse), value: o.warehouse.name },
          { label: t(OR.takenBy), value: <>{o.createdBy ?? '—'} <Muted>{dateTime(o.createdAt)}</Muted></>, full: false },
        ]} />
      </div>
    </div>
  );
}

function ItemsTable({ o }: { o: Order }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[30rem] text-sm">
        <thead className="bg-muted/60 text-[13px] text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-left font-medium">{t(C.product)}</th>
            <th className="px-3 py-2 text-right font-medium">{t(OR.qtyShort)}</th>
            <th className="px-3 py-2 text-right font-medium">{t(OR.price)}</th>
            <th className="px-3 py-2 text-right font-medium">{t(C.total)}</th>
          </tr>
        </thead>
        <tbody>
          {o.items?.map((i) => (
            <tr key={i.id} className="border-t align-top">
              <td className="px-3 py-2">
                <div className="font-medium leading-snug">{i.variant.productName}{i.variant.name && <span className="text-muted-foreground"> — {i.variant.name}</span>}</div>
                <Muted className="num">{i.variant.sku}</Muted>
              </td>
              <td className="num px-3 py-2 text-right">
                <div>{qty(i.quantity)}</div>
                {i.returnedQty > 0 && <div className="mt-1 flex flex-col items-end gap-1"><Badge tone="amber">{t(OR.returnedX(qty(i.returnedQty)))}</Badge>{i.damagedQty > 0 && <Badge tone="red">{t(OR.damagedX(qty(i.damagedQty)))}</Badge>}</div>}
              </td>
              <td className="num px-3 py-2 text-right">{money(i.unitPrice)}</td>
              <td className="num px-3 py-2 text-right font-medium">{money(i.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OrderTotals({ o }: { o: Order }) {
  const due = Math.max(0, Math.round((o.total - o.paid) * 100) / 100);
  const rows: Parameters<typeof Totals>[0]['rows'] = [
    { label: t(SA.subtotal), value: o.subtotal },
    ...(o.deliveryCharge ? [{ label: t(SA.deliveryCharge), value: o.deliveryCharge }] : []),
    ...(o.discount ? [{ label: t(SA.discount), value: o.discount, negative: true }] : []),
    { label: t(SA.total), value: o.total, strong: true },
  ];
  if (o.paid) rows.push({ label: t(o.channel === 'online' ? OR.advance : OR.paidLabel), value: o.paid, tone: 'green' });
  if (o.channel === 'online') {
    if (EDITABLE.includes(o.status)) rows.push({ label: t(OR.codToCollect), value: due, strong: true });
    if (o.status === 'shipped') rows.push({ label: t(OR.codToCollect), value: o.codAmount ?? due, strong: true });
    if (o.status === 'partial' && o.keptValue != null) rows.push({ label: t(OR.keptValue), value: o.keptValue });
    if (o.status === 'delivered' || o.status === 'partial') rows.push({ label: t(OR.codCollected), value: o.codCollected, tone: 'green' });
    if (o.finalTotal != null && CLOSED.includes(o.status)) rows.push({ label: t(OR.finalBill), value: o.finalTotal, strong: true });
  } else if (o.due > 0) rows.push({ label: t(SA.due), value: o.due, tone: 'red' });
  return <Totals rows={rows} />;
}

function CourierBlock({ o }: { o: Order }) {
  const closed = CLOSED.includes(o.status);
  return (
    <Section title={t(OR.courierBlock)}>
      <div className="space-y-3 rounded-lg border p-4">
        <InfoList cols={3} items={[
          { label: t(OR.courier), value: o.courier?.name },
          { label: t(OR.tracking), value: o.trackingCode ? <span className="flex min-w-0 items-start gap-1"><span className="num min-w-0 break-all">{o.trackingCode}</span><Button variant="ghost" size="icon-sm" className="size-6 shrink-0" onClick={() => copyText(o.trackingCode!, t(OR.trackingCopied))} aria-label={t(OR.copyTracking)}><Copy className="size-3" /></Button></span> : null },
          { label: t(OR.shippedAt), value: o.shippedAt ? dateTime(o.shippedAt) : null },
        ]} />
        {(o.consignmentId || o.courierStatus) && <CourierLive o={o} />}
        <div className="grid gap-x-6 gap-y-1.5 border-t pt-3 text-sm sm:grid-cols-2">
          <KV label={t(OR.courierCharge)} v={o.courierCharge} />
          <KV label={t(OR.codCharge)} v={o.codCharge} />
          {(o.returnCharge > 0 || ['partial', 'returned'].includes(o.status)) && <KV label={t(OR.returnCharge)} v={o.returnCharge} />}
          <KV label={t(OR.packagingCost)} v={o.packagingCost} />
        </div>
        {closed && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <div>
              <div className="text-sm font-semibold">{t(OR.courierNet)}</div>
              <Muted>{t(OR.courierNetHelp)}</Muted>
            </div>
            <div className="text-right">
              <Signed v={o.courierNet} className="text-lg font-semibold" />
              <div className="mt-0.5">{o.payout ? <Badge tone="green">{t(OR.settledIn)} <span className="num">{o.payout.code}</span> · {date(o.payout.date)}</Badge> : <Badge tone="amber">{t(OR.notSettled)}</Badge>}</div>
            </div>
          </div>
        )}
      </div>
    </Section>
  );
}

const KV = ({ label, v }: { label: ReactNode; v: number }) => (
  <div className="flex items-center justify-between gap-4"><span className="text-muted-foreground">{label}</span><span className="num">{money(v)}</span></div>
);

function ProfitBlock({ o }: { o: Order }) {
  if (o.profit == null) return <p className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">{t(OR.profitLater)}</p>;
  const charges = o.courierCharge + o.codCharge + o.returnCharge;
  return (
    <Section title={t(OR.profitBlock)}>
      <div className="rounded-lg border p-4">
        <Totals rows={[
          { label: t(OR.finalBill), value: o.finalTotal ?? 0 },
          { label: t(OR.cogs), value: o.cogs ?? 0, negative: true },
          ...(charges ? [{ label: t(OR.chargesTotal), value: charges, negative: true }] : []),
          ...(o.packagingCost ? [{ label: t(OR.packagingCost), value: o.packagingCost, negative: true }] : []),
          ...(o.damagedCost ? [{ label: t(OR.damagedCost), value: o.damagedCost, negative: true }] : []),
          { label: t(OR.profit), value: o.profit, strong: true, tone: o.profit < 0 ? 'red' as const : 'green' as const },
        ]} />
      </div>
    </Section>
  );
}

function PaymentRow({ p, canVoid, onVoid }: { p: CustomerPaymentRow; canVoid: boolean; onVoid: () => void }) {
  const acc = typeof p.account === 'string' ? p.account : p.account?.name;
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm', p.voidedAt && 'opacity-60')}>
      <Code>{p.code}</Code>
      <span className="num">{date(p.date)}</span>
      <Badge tone={p.kind === 'refund' ? 'amber' : 'green'}>{t(p.kind === 'refund' ? SA.refund : SA.receive)}</Badge>
      <Muted>{acc}</Muted>
      {p.voidedAt && <Badge tone="red" title={p.voidReason ?? ''}>{t(OR.voided)}</Badge>}
      {p.note && <Muted className="basis-full sm:basis-auto">{p.note}</Muted>}
      <span className={cn('num ml-auto font-medium', p.voidedAt && 'line-through', p.kind === 'refund' && !p.voidedAt && 'text-amber-700 dark:text-amber-400')}>{p.kind === 'refund' ? '− ' : ''}{money(p.amount)}</span>
      {canVoid && <Button variant="ghost" size="icon-sm" onClick={onVoid} aria-label={t(OR.voidPayment)}><Ban className="text-muted-foreground" /></Button>}
    </div>
  );
}

function Timeline({ events }: { events: OrderEvent[] }) {
  return (
    <Section title={t(OR.timeline)}>
      <ol className="relative ml-2 space-y-4 border-l pl-5">
        {[...events].reverse().map((e) => (
          <li key={e.id} className="relative">
            <span className={cn('absolute -left-[1.6rem] top-1 size-2.5 rounded-full ring-4 ring-card', e.to === 'cancelled' || e.to === 'returned' ? 'bg-destructive' : e.to === 'delivered' || e.to === 'partial' ? 'bg-emerald-500' : 'bg-primary')} />
            <div className="flex flex-wrap items-center gap-1.5 text-sm">
              {!e.from ? <span className="font-medium">{t(OR.created)}</span>
                : e.from === e.to ? <span className="font-medium">{t(OR.updated)}</span>
                  : <><OrderStatusBadge status={e.from} /><ArrowRight className="size-3.5 text-muted-foreground" /><OrderStatusBadge status={e.to} /></>}
              {!e.from && <OrderStatusBadge status={e.to} />}
            </div>
            {e.note && <p className="mt-1 text-sm text-muted-foreground">{e.note}</p>}
            <Muted className="num mt-0.5 block">{dateTime(e.at)}{e.user ? ` · ${e.user}` : ''}</Muted>
          </li>
        ))}
      </ol>
    </Section>
  );
}
