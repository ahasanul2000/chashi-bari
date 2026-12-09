import { useEffect, useId, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAccounts, useAction, useCourierOptions, useOrderSettings, useWarehouses } from '@/lib/queries';
import type { Order } from '@/lib/types';
import { cn, money, qty, today } from '@/lib/utils';
import { Button, Input, Switch, Textarea } from '@/components/ui/core';
import { Dialog, Select } from '@/components/ui/overlay';
import { DatePicker } from '@/components/ui/date-picker';
import { Field, NumberInput } from '@/components/form';
import { Signed } from '@/components/sales';
import { Muted } from '@/components/common';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { OR } from '@/i18n/orders';
import { SA } from '@/i18n/sales';

/** কাজ শেষে যেসব তালিকা পুরনো হয়ে যায় */
export const ORDER_INVALIDATE = ['/orders', '/dashboard', '/stock', '/accounts', '/cod', '/customers', '/customer-payments', '/sales', '/reports'];

const n = (v: string) => (v === '' || isNaN(Number(v)) ? 0 : Number(v));
const r2 = (v: number) => Math.round(v * 100) / 100;
const s = (v: number | null | undefined) => (v ? String(v) : '');
/** null পাঠালে backend আগের মান রাখে */
const opt = (v: string) => (v === '' ? null : Number(v));

interface DialogProps { order: Order; open: boolean; onOpenChange: (o: boolean) => void }

/** ছোট info সারি: label বামে, টাকা ডানে */
function SumRow({ label, children, strong, className }: { label: React.ReactNode; children: React.ReactNode; strong?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-center justify-between gap-4 text-sm', strong && 'font-semibold', className)}>
      <span className={cn(!strong && 'text-muted-foreground')}>{label}</span><span className="num">{children}</span>
    </div>
  );
}

function MoneyIn({ label, value, onChange, hint, autoFocus }: { label: React.ReactNode; value: string; onChange: (v: string) => void; hint?: React.ReactNode; autoFocus?: boolean }) {
  const id = useId();
  return <Field label={label} htmlFor={id} hint={hint}><NumberInput id={id} value={value} onChange={onChange} prefix="৳" placeholder="0" autoFocus={autoFocus} /></Field>;
}

function DateIn({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return <Field label={t(C.date)} htmlFor={id} required><DatePicker id={id} value={value} onChange={onChange} max={today()} /></Field>;
}

function NoteIn({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const id = useId();
  return <Field label={t(C.note)} htmlFor={id}><Textarea id={id} rows={2} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? t(C.optional)} className="min-h-14" /></Field>;
}

/* ───────── Ship ───────── */
export function ShipDialog({ order: o, open, onOpenChange }: DialogProps) {
  const couriers = useCourierOptions();
  const settings = useOrderSettings();
  const [courierId, setCourierId] = useState('');
  const [tracking, setTracking] = useState('');
  const [charge, setCharge] = useState('');
  const [packaging, setPackaging] = useState('');
  const [err, setErr] = useState(false);
  const trId = useId(); const cId = useId();
  useEffect(() => {
    if (!open) return;
    const def = couriers.list.find((c) => c.isDefault) ?? couriers.list[0];
    setCourierId(o.courier ? String(o.courier.id) : def ? String(def.id) : '');
    setTracking(o.trackingCode ?? ''); setCharge(s(o.courierCharge));
    setPackaging(s(o.packagingCost || settings.data?.defaultPackagingCost)); setErr(false);
  }, [open, couriers.list.length, settings.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = useAction(() => post(`/orders/${o.id}/ship`, { courierId: Number(courierId), trackingCode: tracking.trim() || null, courierCharge: opt(charge), packagingCost: opt(packaging) }), {
    invalidate: ORDER_INVALIDATE, success: t(OR.shippedToast(o.code)), onSuccess: () => onOpenChange(false),
  });
  const cod = Math.max(0, r2(o.total - o.paid));
  const submit = () => { if (!courierId) return setErr(true); act.mutate(); };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(OR.shipTitle)} description={t(OR.shipDesc(money(cod)))}
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button><Button onClick={submit} loading={act.isPending}>{t(OR.shipBtn)}</Button></>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        {!couriers.isLoading && !couriers.list.length && <Warn>{t(OR.noCourier)}</Warn>}
        <Field label={t(OR.courier)} htmlFor={cId} required error={err && !courierId ? t(OR.selectCourier) : undefined}>
          <Select id={cId} value={courierId} onChange={setCourierId} options={couriers.options} invalid={err && !courierId} />
        </Field>
        <Field label={t(OR.tracking)} htmlFor={trId}><Input id={trId} value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder={t(OR.trackingPh)} className="num" autoFocus /></Field>
        <div className="grid grid-cols-2 gap-4">
          <MoneyIn label={t(OR.courierCharge)} value={charge} onChange={setCharge} />
          <MoneyIn label={t(OR.packagingCost)} value={packaging} onChange={setPackaging} />
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/* ───────── Deliver (সব বা আংশিক) ───────── */
export function DeliverDialog({ order: o, open, onOpenChange, partial }: DialogProps & { /** courier আংশিক জানালে: ফেরতের ঘর খোলা অবস্থায় */ partial?: boolean }) {
  const [d, setD] = useState(today());
  const [all, setAll] = useState(true);
  const [ret, setRet] = useState<Record<number, string>>({});
  const [collected, setCollected] = useState('');
  const [touched, setTouched] = useState(false);
  const [courierCharge, setCourierCharge] = useState('');
  const [codCharge, setCodCharge] = useState('');
  const [returnCharge, setReturnCharge] = useState('');
  const [note, setNote] = useState('');
  const items = o.items ?? [];
  useEffect(() => {
    if (!open) return;
    setD(today()); setAll(!partial); setRet({}); setTouched(false); setNote('');
    setCourierCharge(s(o.courierCharge)); setCodCharge(s(o.codCharge)); setReturnCharge(s(o.returnCharge));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const kept = items.reduce((sum, i) => sum + Math.max(0, i.quantity - (all ? 0 : n(ret[i.id] ?? ''))) * i.unitPrice, 0);
  const anyReturned = !all && items.some((i) => n(ret[i.id] ?? '') > 0);
  const everyReturned = !all && items.length > 0 && items.every((i) => n(ret[i.id] ?? '') >= i.quantity);
  const over = items.filter((i) => n(ret[i.id] ?? '') > i.quantity).map((i) => i.id);
  const expected = anyReturned ? r2(Math.max(kept + o.deliveryCharge - o.discount - o.paid, 0)) : (o.codAmount ?? Math.max(0, r2(o.total - o.paid)));
  useEffect(() => { if (!touched) setCollected(String(expected)); }, [expected, touched]);
  const net = r2(n(collected) - n(courierCharge) - n(codCharge) - (anyReturned ? n(returnCharge) : 0));
  const diff = r2(n(collected) - expected);

  const act = useAction(() => post(`/orders/${o.id}/deliver`, {
    date: d, codCollected: n(collected), courierCharge: opt(courierCharge), codCharge: opt(codCharge),
    returnCharge: anyReturned ? opt(returnCharge) : null, note: note.trim() || null,
    returns: anyReturned ? items.map((i) => ({ itemId: i.id, quantity: n(ret[i.id] ?? '') })).filter((r) => r.quantity > 0) : undefined,
  }), { invalidate: ORDER_INVALIDATE, success: t(OR.deliveredToast(o.code)), onSuccess: () => onOpenChange(false) });
  const blocked = over.length > 0 || everyReturned || collected === '';

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(OR.deliverTitle)} description={`${o.code} · ${o.customerName ?? ''}`} size="lg"
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button><Button onClick={() => act.mutate()} loading={act.isPending} disabled={blocked}>{t(OR.deliverBtn)}</Button></>}>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2"><DateIn value={d} onChange={setD} /></div>
        <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border bg-card px-3 py-2.5">
          <span className="min-w-0"><span className="block text-sm font-medium">{t(OR.tookAll)}</span><span className="mt-0.5 block text-xs text-muted-foreground">{t(OR.tookAllHint)}</span></span>
          <Switch checked={all} onCheckedChange={(v) => { setAll(v); setTouched(false); }} className="mt-0.5" aria-label={t(OR.tookAll)} />
        </label>
        {!all && (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[26rem] text-sm">
              <thead className="bg-muted/60 text-[13px] text-muted-foreground">
                <tr><th className="px-3 py-2 text-left font-medium">{t(C.product)}</th><th className="px-3 py-2 text-right font-medium">{t(OR.sent)}</th><th className="w-32 px-3 py-2 text-right font-medium">{t(OR.returnedQty)}</th></tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} className="border-t align-top">
                    <td className="px-3 py-2"><div className="font-medium leading-snug">{i.variant.productName}{i.variant.name && <span className="text-muted-foreground"> — {i.variant.name}</span>}</div><Muted className="num">{money(i.unitPrice)}</Muted></td>
                    <td className="num px-3 py-2 pt-3 text-right">{qty(i.quantity)}</td>
                    <td className="px-3 py-2">
                      <label className="block"><span className="sr-only">{t(OR.returnedQty)}</span><NumberInput value={ret[i.id] ?? ''} onChange={(v) => { setRet((r) => ({ ...r, [i.id]: v })); setTouched(false); }} placeholder="0" invalid={over.includes(i.id)} /></label>
                      {over.includes(i.id) && <p className="mt-1 text-xs text-destructive">{t(OR.tooManyReturned)}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {everyReturned && <p className="border-t px-3 py-2 text-xs text-destructive">{t(OR.allReturnedHint)}</p>}
          </div>
        )}
        <div className="rounded-lg bg-muted/60 px-3 py-2.5"><SumRow label={t(OR.expectedCod)} strong>{money(expected)}</SumRow></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <MoneyIn label={t(OR.codCollectedLabel)} value={collected} onChange={(v) => { setCollected(v); setTouched(true); }}
            hint={diff ? <span className="text-amber-700 dark:text-amber-400">{t(OR.codDiff(money(diff)))}</span> : undefined} />
          <MoneyIn label={t(OR.courierCharge)} value={courierCharge} onChange={setCourierCharge} />
          <MoneyIn label={t(OR.codCharge)} value={codCharge} onChange={setCodCharge} />
          {anyReturned && <MoneyIn label={t(OR.returnCharge)} value={returnCharge} onChange={setReturnCharge} />}
        </div>
        <SumRow label={t(OR.courierWillPay)} strong className="border-t pt-3"><Signed v={net} /></SumRow>
        <NoteIn value={note} onChange={setNote} />
      </div>
    </Dialog>
  );
}

/* ───────── Return (পুরো ফেরত) ───────── */
export function ReturnDialog({ order: o, open, onOpenChange }: DialogProps) {
  const [d, setD] = useState(today());
  const [courierCharge, setCourierCharge] = useState('');
  const [returnCharge, setReturnCharge] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { if (open) { setD(today()); setCourierCharge(s(o.courierCharge)); setReturnCharge(s(o.returnCharge)); setNote(''); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = useAction(() => post(`/orders/${o.id}/return`, { date: d, courierCharge: opt(courierCharge), returnCharge: opt(returnCharge), note: note.trim() || null }), {
    invalidate: ORDER_INVALIDATE, success: t(OR.returnedToast(o.code)), onSuccess: () => onOpenChange(false),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(OR.returnTitle)} description={`${o.code} · ${o.customerName ?? ''}`}
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button><Button variant="destructive" onClick={() => act.mutate()} loading={act.isPending}>{t(OR.returnBtn)}</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t(OR.returnDesc)}</p>
        <div className="grid gap-4 sm:grid-cols-2"><DateIn value={d} onChange={setD} /></div>
        <div className="grid grid-cols-2 gap-4">
          <MoneyIn label={t(OR.courierCharge)} value={courierCharge} onChange={setCourierCharge} />
          <MoneyIn label={t(OR.returnCharge)} value={returnCharge} onChange={setReturnCharge} />
        </div>
        <SumRow label={t(OR.weOweCourier)} strong className="border-t pt-3"><Signed v={-r2(n(courierCharge) + n(returnCharge))} /></SumRow>
        <NoteIn value={note} onChange={setNote} />
      </div>
    </Dialog>
  );
}

/* ───────── ফেরত মাল গুদামে নেওয়া ───────── */
export function ReceiveReturnDialog({ order: o, open, onOpenChange }: DialogProps) {
  const wh = useWarehouses({ onlyMine: true });
  const lines = useMemo(() => (o.items ?? []).filter((i) => i.returnedQty > 0), [o.items]);
  const [vals, setVals] = useState<Record<number, { good: string; damaged: string }>>({});
  const [warehouseId, setWarehouseId] = useState('');
  const [note, setNote] = useState('');
  const whId = useId();
  useEffect(() => {
    if (!open) return;
    setVals(Object.fromEntries(lines.map((i) => [i.id, { good: String(i.returnedQty), damaged: '' }])));
    setWarehouseId(String(o.warehouse.id)); setNote('');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const bad = lines.filter((i) => { const v = vals[i.id]; return !v || Math.abs(n(v.good) + n(v.damaged) - i.returnedQty) > 0.0005; }).map((i) => i.id);
  const set = (id: number, k: 'good' | 'damaged', v: string, total: number) => setVals((x) => {
    // একটা বদলালে অন্যটা মিলিয়ে দাও
    const other = k === 'good' ? 'damaged' : 'good';
    const rest = Math.max(0, Math.round((total - n(v)) * 1000) / 1000);
    return { ...x, [id]: { [k]: v, [other]: rest ? String(rest) : '' } as { good: string; damaged: string } };
  });
  const whOptions = wh.options.some((w) => w.value === String(o.warehouse.id)) ? wh.options : [{ value: String(o.warehouse.id), label: o.warehouse.name }, ...wh.options];
  const act = useAction(() => post(`/orders/${o.id}/receive-return`, {
    warehouseId: Number(warehouseId) || null, note: note.trim() || null,
    lines: lines.map((i) => ({ itemId: i.id, good: n(vals[i.id]?.good ?? ''), damaged: n(vals[i.id]?.damaged ?? '') })),
  }), { invalidate: ORDER_INVALIDATE, success: t(OR.receivedToast), onSuccess: () => onOpenChange(false) });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(OR.receiveTitle)} description={t(OR.receiveDesc)} size="lg"
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button><Button onClick={() => act.mutate()} loading={act.isPending} disabled={bad.length > 0}>{t(OR.receiveBtn)}</Button></>}>
      <div className="space-y-4">
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[28rem] text-sm">
            <thead className="bg-muted/60 text-[13px] text-muted-foreground">
              <tr><th className="px-3 py-2 text-left font-medium">{t(C.product)}</th><th className="px-3 py-2 text-right font-medium">{t(OR.returnedQty)}</th><th className="w-28 px-3 py-2 text-right font-medium">{t(OR.good)}</th><th className="w-28 px-3 py-2 text-right font-medium">{t(OR.damaged)}</th></tr>
            </thead>
            <tbody>
              {lines.map((i) => (
                <tr key={i.id} className="border-t align-top">
                  <td className="px-3 py-2"><div className="font-medium leading-snug">{i.variant.productName}{i.variant.name && <span className="text-muted-foreground"> — {i.variant.name}</span>}</div><Muted className="num">{i.variant.sku}</Muted>
                    {bad.includes(i.id) && <p className="mt-1 text-xs text-destructive">{t(OR.mustEqual(qty(i.returnedQty)))}</p>}</td>
                  <td className="num px-3 py-2 pt-3 text-right font-medium">{qty(i.returnedQty)}</td>
                  <td className="px-3 py-2"><label className="block"><span className="sr-only">{t(OR.good)}</span><NumberInput value={vals[i.id]?.good ?? ''} onChange={(v) => set(i.id, 'good', v, i.returnedQty)} invalid={bad.includes(i.id)} placeholder="0" /></label></td>
                  <td className="px-3 py-2"><label className="block"><span className="sr-only">{t(OR.damaged)}</span><NumberInput value={vals[i.id]?.damaged ?? ''} onChange={(v) => set(i.id, 'damaged', v, i.returnedQty)} invalid={bad.includes(i.id)} placeholder="0" /></label></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t(OR.intoWarehouse)} htmlFor={whId}><Select id={whId} value={warehouseId} onChange={setWarehouseId} options={whOptions} /></Field>
        </div>
        <NoteIn value={note} onChange={setNote} />
      </div>
    </Dialog>
  );
}

/* ───────── বাতিল ───────── */
export function CancelDialog({ order: o, open, onOpenChange }: DialogProps) {
  const { can } = useAuth();
  const acc = useAccounts();
  const [reason, setReason] = useState('');
  const [accountId, setAccountId] = useState('');
  const [touched, setTouched] = useState(false);
  const rId = useId(); const aId = useId();
  useEffect(() => { if (open) { setReason(''); setTouched(false); setAccountId(acc.defaultId); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const needRefund = o.paid > 0;
  const canRefund = can('customers.pay');
  const act = useAction(() => post(`/orders/${o.id}/cancel`, { reason: reason.trim(), refund: needRefund ? { accountId: Number(accountId), amount: o.paid } : null }), {
    invalidate: ORDER_INVALIDATE, success: t(OR.cancelledToast(o.code)), onSuccess: () => onOpenChange(false),
  });
  const submit = () => { setTouched(true); if (!reason.trim() || (needRefund && !accountId)) return; act.mutate(); };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(OR.cancelTitle(o.code))} description={t(OR.cancelDesc)}
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.keep)}</Button><Button variant="destructive" onClick={submit} loading={act.isPending} disabled={needRefund && !canRefund}>{t(OR.cancelBtn)}</Button></>}>
      <div className="space-y-4">
        <Field label={t(C.cancelReason)} htmlFor={rId} required error={touched && !reason.trim() ? t(C.writeX(t(C.reason))) : undefined}>
          <Textarea id={rId} autoFocus rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t(OR.cancelReasonPh)} aria-invalid={(touched && !reason.trim()) || undefined} className="min-h-16" />
        </Field>
        {needRefund && (
          <div className="space-y-3 rounded-lg border border-amber-300/60 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/40">
            <p className="text-sm text-amber-900 dark:text-amber-200">{t(OR.refundNeeded(money(o.paid)))}</p>
            {canRefund ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label={t(OR.refundFrom)} htmlFor={aId} required><Select id={aId} value={accountId} onChange={setAccountId} options={acc.options} invalid={touched && !accountId} /></Field>
                <Field label={t(C.amount)}><NumberInput value={String(o.paid)} onChange={() => {}} prefix="৳" disabled /></Field>
              </div>
            ) : <p className="text-sm font-medium text-destructive">{t(OR.noRefundPerm)}</p>}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/* ───────── অগ্রিম নেওয়া / ফেরত ───────── */
export function PaymentDialog({ order: o, open, onOpenChange, kinds }: DialogProps & { kinds: ('receive' | 'refund')[] }) {
  const acc = useAccounts();
  const [kind, setKind] = useState<'receive' | 'refund'>('receive');
  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [d, setD] = useState(today());
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const aId = useId(); const amtId = useId();
  const due = Math.max(0, r2(o.total - o.paid));
  const max = kind === 'receive' ? due : o.paid;
  useEffect(() => {
    if (!open) return;
    const k = kinds[0] ?? 'receive';
    setKind(k); setAccountId(acc.defaultId); setAmount(''); setD(today()); setNote(''); setTouched(false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = useAction(() => post(`/orders/${o.id}/payments`, { date: d, accountId: Number(accountId), amount: n(amount), kind, note: note.trim() || null }), {
    invalidate: ORDER_INVALIDATE, success: () => t(OR.paymentToast(money(n(amount)))), onSuccess: () => onOpenChange(false),
  });
  const amountErr = touched && (n(amount) <= 0 ? t(OR.amountRequired) : n(amount) > max ? t(OR.maxX(money(max))) : undefined);
  const submit = () => { setTouched(true); if (n(amount) <= 0 || n(amount) > max || !accountId) return; act.mutate(); };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(OR.paymentTitle)} description={o.code}
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button><Button onClick={submit} loading={act.isPending}>{t(OR.saveBtn)}</Button></>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        {kinds.length > 1 && (
          <div role="radiogroup" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
            {kinds.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => { setKind(k); setAmount(''); setTouched(false); }}
                className={cn('h-8 rounded-md text-sm font-medium transition', kind === k ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                {t(k === 'receive' ? OR.kindReceive : OR.kindRefund)}
              </button>
            ))}
          </div>
        )}
        <div className="space-y-1.5 rounded-lg bg-muted/60 px-3 py-2.5">
          <SumRow label={t(OR.total)}>{money(o.total)}</SumRow>
          <SumRow label={t(OR.paidNow)}>{money(o.paid)}</SumRow>
          <SumRow label={t(OR.dueNow)} strong>{money(due)}</SumRow>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t(C.amount)} htmlFor={amtId} required error={amountErr || undefined} action={max > 0 ? <Button type="button" variant="link" size="sm" onClick={() => setAmount(String(max))}>{money(max)}</Button> : undefined}>
            <NumberInput id={amtId} value={amount} onChange={setAmount} prefix="৳" placeholder="0" invalid={!!amountErr} autoFocus />
          </Field>
          <DateIn value={d} onChange={setD} />
        </div>
        <Field label={t(SA.account)} htmlFor={aId} required>
          <Select id={aId} value={accountId} onChange={setAccountId} options={acc.options} invalid={touched && !accountId} />
        </Field>
        <NoteIn value={note} onChange={setNote} placeholder={t(OR.notePh)} />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

export function Warn({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200', className)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0" /><div className="min-w-0">{children}</div>
    </div>
  );
}
