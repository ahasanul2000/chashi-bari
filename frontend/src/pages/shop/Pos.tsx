import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, FileText, Minus, Plus, Printer, ReceiptText, ShoppingCart, Store, Trash2, UserPlus, Warehouse as WarehouseIcon } from 'lucide-react';
import { errMsg, get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAccounts, useInvalidate, useWarehouses } from '@/lib/queries';
import type { Customer, VariantHit } from '@/lib/types';
import { cn, enDigits, money, qty, today } from '@/lib/utils';
import { Badge, Button, Card, Input, Kbd } from '@/components/ui/core';
import { Dialog, Select, useConfirm } from '@/components/ui/overlay';
import { NumberInput } from '@/components/form';
import { VariantPicker } from '@/components/variant-picker';
import { PaymentsEditor, payLinesToApi, payTotal, type PayLine } from '@/components/sales';
import { Muted } from '@/components/common';
import { CustomerCard, CustomerSearch, MONEY_KEYS, openPrint, r2 } from './shared';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { SA } from '@/i18n/sales';
import { SH } from '@/i18n/shop';

type Mode = 'pos' | 'wholesale';
interface CartLine {
  key: string; variantId: number; productName: string; variantName: string; sku: string; unit: string | null;
  available: number; sellPrice: number; wholesalePrice: number | null; quantity: string; price: string; priceEdited?: boolean;
}
interface Draft {
  mode: Mode; warehouseId: string; lines: CartLine[]; discount: string; note: string;
  customer: Customer | null; phone: string; name: string;
  pays: PayLine[]; paysEdited: boolean; cashReceived: string;
}
interface SaleResult { id: number; code: string; total: number; paid: number; due: number; change: number; customer: string | null }

const KEY = 'hg.pos.draft';
const n = (v: string) => (v === '' || isNaN(Number(v)) ? 0 : Number(v));
const PHONE = /^01[3-9]\d{8}$/;
const normPhone = (v: string) => { const d = enDigits(v).replace(/[^\d]/g, ''); return d.startsWith('880') ? d.slice(2) : d.startsWith('88') && d.length === 13 ? d.slice(2) : d; };
const priceFor = (l: Pick<CartLine, 'sellPrice' | 'wholesalePrice'>, mode: Mode) => String(mode === 'wholesale' ? l.wholesalePrice ?? l.sellPrice : l.sellPrice);
const blank = (mode: Mode, warehouseId: string): Draft => ({ mode, warehouseId, lines: [], discount: '', note: '', customer: null, phone: '', name: '', pays: [], paysEdited: false, cashReceived: '' });
function load(): Draft | null {
  try { const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); return v && Array.isArray(v.lines) ? v : null; } catch { return null; }
}
const focusSearch = () => setTimeout(() => document.querySelector<HTMLInputElement>('#pos-search input')?.focus(), 20);

export default function Pos() {
  const { can } = useAuth();
  const canPos = can('pos.sell'), canWs = can('wholesale.sell'), canDiscount = can('sales.discount'), canCustomers = can('customers.view');
  const confirm = useConfirm();
  const invalidate = useInvalidate();
  const wh = useWarehouses({ onlyMine: true });
  const acc = useAccounts();
  const [sp, setSp] = useSearchParams();
  const defMode: Mode = canPos ? 'pos' : 'wholesale';
  const [d, setD] = useState<Draft>(() => {
    const s = load();
    if (!s) return blank(defMode, '');
    return { ...s, mode: (s.mode === 'wholesale' ? canWs : canPos) ? s.mode : defMode };
  });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SaleResult | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const patch = useCallback((p: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => setD((x) => ({ ...x, ...(typeof p === 'function' ? p(x) : p) })), []);

  useEffect(() => { sessionStorage.setItem(KEY, JSON.stringify(d)); }, [d]);
  useEffect(() => { document.title = `${t(SH.posTitle)} · Heshel Ghor`; }, []);
  // গুদাম: আগেরটা না থাকলে নিজের default
  useEffect(() => {
    if (!wh.list.length) return;
    if (!d.warehouseId || !wh.list.some((w) => String(w.id) === d.warehouseId)) patch({ warehouseId: wh.defaultId });
  }, [wh.list, wh.defaultId, d.warehouseId, patch]);
  // রিফ্রেশের পর পুরনো cart ফেরত এলে জানিয়ে দাও
  useEffect(() => { if (d.lines.length) toast.info(t(SH.cartRestored(d.lines.length))); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ?customerId= → সেই customer বাছাই, wholesale mode
  const qCustomer = sp.get('customerId');
  useEffect(() => {
    if (!qCustomer) return;
    get<Customer>(`/customers/${qCustomer}`).then((c) => {
      setD((x) => {
        const mode: Mode = canWs ? 'wholesale' : x.mode;
        return { ...x, customer: c, phone: '', name: '', mode, lines: x.lines.map((l) => (l.priceEdited ? l : { ...l, price: priceFor(l, mode) })) };
      });
    }).catch((e) => toast.error(errMsg(e)));
    setSp((p) => { const nx = new URLSearchParams(p); nx.delete('customerId'); return nx; }, { replace: true });
  }, [qCustomer]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ───── হিসাব ───── */
  const subtotal = r2(d.lines.reduce((s, l) => s + n(l.quantity) * n(l.price), 0));
  const discount = canDiscount ? n(d.discount) : 0;
  const total = r2(Math.max(0, subtotal - discount));
  const itemCount = d.lines.reduce((s, l) => s + n(l.quantity), 0);
  // হাতে না বদলানো পর্যন্ত একটা payment = মোট বিল (default account)
  const pays: PayLine[] = d.paysEdited ? d.pays : [{ accountId: d.pays[0]?.accountId || acc.defaultId, amount: total ? String(total) : '' }];
  const setPays = (v: PayLine[]) => patch({ pays: v, paysEdited: !(v.length === 1 && n(v[0].amount) === total) });
  const accType = (id: string) => acc.list.find((a) => String(a.id) === id)?.type;
  const cashIdx = pays.findIndex((p) => accType(p.accountId) === 'cash');
  const cashAmt = cashIdx >= 0 ? n(pays[cashIdx].amount) : 0;
  const hasReceived = cashIdx >= 0 && d.cashReceived !== '';
  const received = n(d.cashReceived);
  const change = hasReceived ? r2(Math.max(0, received - cashAmt)) : 0;
  const effPays = pays.map((p, i) => (i === cashIdx && hasReceived ? { ...p, amount: String(Math.min(received, cashAmt)) } : p));
  const paid = payTotal(effPays);
  const due = r2(Math.max(0, total - paid));
  const over = paid > total + 0.001;

  /* ───── Customer ───── */
  const phone = normPhone(d.phone);
  const phoneOk = PHONE.test(phone);
  const lookup = useQuery({
    queryKey: ['/customers/by-phone', phone], queryFn: () => get<Customer | null>(`/customers/by-phone/${phone}`),
    enabled: phoneOk && !d.customer && canCustomers, staleTime: 30_000, retry: false,
  });
  useEffect(() => {
    if (lookup.data && !d.customer && phoneOk) {
      patch({ customer: lookup.data, phone: '', name: '' });
      toast.success(t(SH.foundCustomer(lookup.data.name)));
    }
  }, [lookup.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasCustomer = !!d.customer || phoneOk;
  const wsCustomerOk = !!d.customer || (phoneOk && !!d.name.trim());
  const curDue = d.customer?.stats?.due;
  const limit = d.customer?.creditLimit;
  const projected = curDue != null ? r2(curDue + due) : null;
  const overLimit = limit != null && projected != null && due > 0 && projected > limit;

  /* ───── Cart ───── */
  const add = (h: VariantHit) => {
    let key = '';
    setD((x) => {
      const ex = x.lines.find((l) => l.variantId === h.id);
      if (ex) { key = ex.key; return { ...x, lines: x.lines.map((l) => (l.key === ex.key ? { ...l, quantity: String(r2(n(l.quantity) + 1)), available: h.available } : l)) }; }
      key = `${h.id}-${Date.now()}`;
      const line: CartLine = { key, variantId: h.id, productName: h.productName, variantName: h.variantName, sku: h.sku, unit: h.unit, available: h.available, sellPrice: h.sellPrice, wholesalePrice: h.wholesalePrice, quantity: '1', price: '' };
      line.price = priceFor(line, x.mode);
      return { ...x, lines: [...x.lines, line] };
    });
    setTimeout(() => {
      setFlash(key);
      document.getElementById(`line-${key}`)?.scrollIntoView({ block: 'nearest' });
      setTimeout(() => setFlash((f) => (f === key ? null : f)), 700);
    }, 0);
  };
  const update = (key: string, p: Partial<CartLine>) => patch((x) => ({ lines: x.lines.map((l) => (l.key === key ? { ...l, ...p } : l)) }));
  const remove = (key: string) => { patch((x) => ({ lines: x.lines.filter((l) => l.key !== key) })); focusSearch(); };
  const step = (l: CartLine, by: number) => update(l.key, { quantity: String(Math.max(1, r2(n(l.quantity) + by))) });
  const setMode = (mode: Mode) => { patch((x) => ({ mode, lines: x.lines.map((l) => (l.priceEdited ? l : { ...l, price: priceFor(l, mode) })) })); focusSearch(); };
  const clearCart = async () => {
    if (d.lines.length && !(await confirm({ title: t(SH.clearCartTitle), description: t(SH.clearCartDesc), tone: 'danger', confirmText: t(SH.clearCart) }))) return;
    setD((x) => blank(x.mode, x.warehouseId));
    focusSearch();
  };

  /* ───── বিক্রি ───── */
  const submit = async () => {
    if (busy || result) return;
    if (!d.lines.length) { toast.error(t(C.needOneLine)); focusSearch(); return; }
    const bad = d.lines.find((l) => n(l.quantity) <= 0);
    if (bad) { toast.error(t(SH.qtyMissing(bad.productName))); document.getElementById(`qty-${bad.key}`)?.focus(); return; }
    const noPrice = d.lines.find((l) => l.price === '');
    if (noPrice) { toast.error(t(SH.priceMissing(noPrice.productName))); return; }
    if (discount > subtotal) { toast.error(t(SH.discountTooBig)); return; }
    if (over) { toast.error(t(SH.payOverTotal)); return; }
    if (d.phone && !phoneOk) { toast.error(t(SH.phoneInvalid)); document.getElementById('pos-phone')?.focus(); return; }
    if (d.mode === 'wholesale' && !wsCustomerOk) { toast.error(t(SH.wsNeedsCustomer)); return; }
    if (due > 0 && !hasCustomer) { toast.error(t(SH.dueNeedsCustomer)); return; }
    setBusy(true);
    try {
      const newCust = !d.customer && (phoneOk || d.name.trim()) ? { name: d.name.trim() || null, phone: phoneOk ? phone : null } : null;
      const r = await post<{ id: number; code: string; total: number; paid: number; due: number }>('/orders', {
        channel: d.mode, date: today(), warehouseId: Number(d.warehouseId),
        customerId: d.customer?.id ?? null, customer: newCust,
        items: d.lines.map((l) => ({ variantId: l.variantId, quantity: n(l.quantity), unitPrice: n(l.price) })),
        deliveryCharge: 0, discount, note: d.note.trim() || null, payments: payLinesToApi(effPays),
      });
      setResult({ id: r.id, code: r.code, total: r.total, paid: r.paid, due: r.due, change, customer: d.customer?.name ?? (d.name.trim() || null) });
      setD((x) => blank(x.mode, x.warehouseId));
      invalidate(...MONEY_KEYS);
    } catch (e) {
      toast.error(errMsg(e));
    } finally { setBusy(false); }
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;
  const newSale = () => { setResult(null); focusSearch(); };

  // কীবোর্ড: F2 খোঁজা, F9 / Ctrl+Enter বিক্রি; ফলাফলে Enter = নতুন বিক্রি, P = রসিদ
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (result) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') { e.preventDefault(); newSale(); }
        else if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey) { e.preventDefault(); openPrint(result.id, 'receipt'); }
        return;
      }
      if (e.key === 'F2') { e.preventDefault(); focusSearch(); }
      else if (e.key === 'F9' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); submitRef.current(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  const modeOptions = useMemo(() => [
    ...(canPos ? [{ value: 'pos' as Mode, label: t(SH.modeShop), icon: Store }] : []),
    ...(canWs ? [{ value: 'wholesale' as Mode, label: t(SA.chWholesale), icon: WarehouseIcon }] : []),
  ], [canPos, canWs]);

  return (
    <div className="flex flex-col gap-4 lg:-my-2 lg:h-[calc(100dvh-3.75rem-3rem)]">
      {/* উপরের সারি */}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto flex items-center gap-2 text-xl font-semibold tracking-tight"><ShoppingCart className="size-5 text-primary" />{t(SH.posTitle)}</h1>
        {modeOptions.length > 1 && (
          <div role="radiogroup" aria-label={t(SH.saleType)} className="inline-flex h-9 items-center rounded-lg border bg-card p-0.5">
            {modeOptions.map((m) => (
              <button key={m.value} type="button" role="radio" aria-checked={d.mode === m.value} onClick={() => setMode(m.value)}
                className={cn('inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors [&_svg]:size-4',
                  d.mode === m.value ? (m.value === 'wholesale' ? 'bg-amber-500 text-white shadow-sm' : 'bg-primary text-primary-foreground shadow-sm') : 'text-muted-foreground hover:text-foreground')}>
                <m.icon />{m.label}
              </button>
            ))}
          </div>
        )}
        {modeOptions.length === 1 && <Badge tone={d.mode === 'wholesale' ? 'amber' : 'violet'}>{modeOptions[0].label}</Badge>}
        {wh.list.length > 1 && <Select value={d.warehouseId} onChange={(v) => patch({ warehouseId: v })} options={wh.options} className="w-44" />}
        <Button variant="outline" size="sm" asChild><Link to="/sales"><ReceiptText />{t(SH.salesTitle)}</Link></Button>
      </div>

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_25rem]">
        {/* বাম: খোঁজা + cart */}
        <Card className="flex min-h-[20rem] flex-col lg:min-h-0">
          <div className="flex items-center gap-2 border-b p-3">
            <div id="pos-search" className="min-w-0 flex-1">
              <VariantPicker warehouseId={d.warehouseId} onPick={add} autoFocus placeholder={t(SH.searchPh)} />
            </div>
            <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline"><Kbd>F2</Kbd></span>
          </div>
          <div className="relative min-h-0 flex-1 overflow-y-auto">
            {!d.lines.length ? (
              <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
                <div className="flex size-12 items-center justify-center rounded-full bg-muted"><ShoppingCart className="size-5 text-muted-foreground" /></div>
                <p className="font-medium">{t(SH.cartEmpty)}</p>
                <p className="max-w-xs text-sm text-muted-foreground">{t(SH.cartEmptyHint)}</p>
              </div>
            ) : (
              <ul className="divide-y">
                {d.lines.map((l, i) => {
                  const q = n(l.quantity);
                  const short = q > l.available;
                  const list = Number(priceFor(l, d.mode));
                  return (
                    <li key={l.key} id={`line-${l.key}`} className={cn('flex flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2.5 sm:gap-x-3 transition-colors sm:flex-nowrap sm:px-4', flash === l.key && 'bg-primary/10')}>
                      <span className="num hidden w-5 shrink-0 text-xs text-muted-foreground sm:block">{i + 1}</span>
                      <div className="min-w-0 basis-full sm:flex-1 sm:basis-auto">
                        <div className="truncate font-medium leading-snug">{l.productName}{l.variantName && <span className="text-muted-foreground"> — {l.variantName}</span>}</div>
                        <div className="num flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                          <span>{l.sku}</span>
                          <span className={cn(short && 'font-medium text-amber-600 dark:text-amber-400')}>
                            {short && <AlertTriangle className="mr-0.5 inline size-3 -translate-y-px" />}{t(SH.stockX(qty(l.available) + (l.unit ? ` ${l.unit}` : '')))}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center">
                        <Button type="button" variant="outline" size="icon-sm" className="rounded-r-none" onClick={() => step(l, -1)} disabled={q <= 1} aria-label={t(SH.qtyLess)}><Minus /></Button>
                        <NumberInput id={`qty-${l.key}`} value={l.quantity} onChange={(v) => update(l.key, { quantity: v })} className="w-14 [&_input]:h-8 [&_input]:rounded-none [&_input]:px-1 [&_input]:text-center" invalid={q <= 0} />
                        <Button type="button" variant="outline" size="icon-sm" className="rounded-l-none" onClick={() => step(l, 1)} aria-label={t(SH.qtyMore)}><Plus /></Button>
                      </div>
                      <div className="w-20 sm:w-24">
                        {canDiscount
                          ? <NumberInput value={l.price} onChange={(v) => update(l.key, { price: v, priceEdited: true })} prefix="৳" className="[&_input]:h-8" invalid={l.price === ''} />
                          : <div className="num text-right text-sm">{money(n(l.price))}</div>}
                        {canDiscount && l.price !== '' && n(l.price) !== list && <button type="button" className="num block w-full text-right text-[11px] text-muted-foreground hover:text-foreground" onClick={() => update(l.key, { price: String(list), priceEdited: false })} title={t(SH.resetPrice)}>{t(SH.listX(money(list)))}</button>}
                      </div>
                      <div className="num ml-auto text-right font-semibold sm:ml-0 sm:w-24">{money(q * n(l.price))}</div>
                      <Button type="button" variant="ghost" size="icon-sm" onClick={() => remove(l.key)} aria-label={t(C.remove)}><Trash2 className="text-muted-foreground" /></Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="flex items-center justify-between gap-3 border-t px-4 py-2.5 text-sm">
            <span className="text-muted-foreground">{t(SH.itemsSummary(d.lines.length, qty(itemCount)))}</span>
            <div className="flex items-center gap-3">
              {d.lines.length > 0 && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearCart}><Trash2 />{t(SH.clearCart)}</Button>}
              <span className="num font-semibold">{money(subtotal)}</span>
            </div>
          </div>
        </Card>

        {/* ডান: customer + টাকা */}
        <Card className="flex flex-col lg:min-h-0">
          <div className="relative min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{t(SH.customer)}</h3>
                {d.mode === 'wholesale' ? <Badge tone="amber">{t(SH.required)}</Badge> : <Muted>{t(SH.optionalWalkIn)}</Muted>}
              </div>
              {d.customer ? (
                <CustomerCard c={d.customer} onClear={() => patch({ customer: null })} extra={<>
                  {overLimit && <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400"><AlertTriangle className="mt-px size-3.5 shrink-0" />{t(SH.overLimit(money(projected), money(limit)))}{!can('sales.credit_override') && ` ${t(SH.overLimitBlocked)}`}</p>}
                  {d.customer.blacklisted && <p className="mt-2 text-xs font-medium text-destructive">{t(SH.blacklistWarn)}</p>}
                </>} />
              ) : (
                <div className="space-y-2">
                  {canCustomers && <CustomerSearch onPick={(c) => { patch({ customer: c, phone: '', name: '' }); focusSearch(); }} placeholder={t(SH.customerSearchPh)} />}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label htmlFor="pos-phone" className="text-xs text-muted-foreground">{t(C.mobile)}</label>
                      <Input id="pos-phone" type="tel" inputMode="tel" placeholder="01XXXXXXXXX" className="num" value={d.phone} autoComplete="off"
                        onChange={(e) => patch({ phone: enDigits(e.target.value).replace(/[^\d+]/g, '') })} aria-invalid={d.phone !== '' && phone.length >= 11 && !phoneOk ? true : undefined} />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="pos-name" className="text-xs text-muted-foreground">{t(C.name)}</label>
                      <Input id="pos-name" value={d.name} onChange={(e) => patch({ name: e.target.value })} placeholder={t(SH.namePh)} autoComplete="off" />
                    </div>
                  </div>
                  {phoneOk && lookup.isFetching && <Muted>{t(SH.lookingUp)}</Muted>}
                  {phoneOk && !lookup.isFetching && !lookup.data && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><UserPlus className="size-3.5" />{t(SH.newCustomerHint)}</p>}
                </div>
              )}
            </section>

            {canDiscount && (
              <section className="grid grid-cols-2 items-end gap-3">
                <div className="space-y-1">
                  <label htmlFor="pos-discount" className="text-sm font-semibold">{t(SA.discount)}</label>
                  <NumberInput id="pos-discount" value={d.discount} onChange={(v) => patch({ discount: v })} prefix="৳" placeholder="0" invalid={discount > subtotal} />
                </div>
                <div className="flex flex-wrap gap-1 pb-0.5">
                  {[5, 10].map((p) => (
                    <Button key={p} type="button" variant="outline" size="sm" disabled={!subtotal} onClick={() => patch({ discount: String(Math.round((subtotal * p) / 100)) })}>{p}%</Button>
                  ))}
                </div>
              </section>
            )}

            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{t(SH.payment)}</h3>
                <div className="flex gap-3">
                  {d.paysEdited && <Button type="button" variant="link" size="sm" onClick={() => patch({ paysEdited: false, pays: [pays[0] ?? { accountId: acc.defaultId, amount: '' }] })}>{t(SH.fullPaid)}</Button>}
                  {total > 0 && hasCustomer && paid > 0 && <Button type="button" variant="link" size="sm" onClick={() => setPays([{ accountId: pays[0]?.accountId || acc.defaultId, amount: '' }])}>{t(SH.allOnCredit)}</Button>}
                </div>
              </div>
              <PaymentsEditor value={pays} onChange={setPays} max={total} />
              {cashIdx >= 0 && (
                <div className="rounded-lg border border-dashed p-3">
                  <div className="grid grid-cols-2 items-center gap-3">
                    <label htmlFor="pos-cash" className="text-sm">{t(SH.cashReceived)}</label>
                    <NumberInput id="pos-cash" value={d.cashReceived} onChange={(v) => patch({ cashReceived: v })} prefix="৳" placeholder={cashAmt ? String(cashAmt) : '0'} />
                  </div>
                  {hasReceived && (
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-sm text-muted-foreground">{t(SH.changeToReturn)}</span>
                      <span className="num text-xl font-bold text-emerald-600 dark:text-emerald-400">{money(change)}</span>
                    </div>
                  )}
                  {hasReceived && received < cashAmt && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t(SH.cashShort(money(r2(cashAmt - received))))}</p>}
                </div>
              )}
            </section>

            <section className="space-y-1">
              <label htmlFor="pos-note" className="text-xs text-muted-foreground">{t(C.note)}</label>
              <Input id="pos-note" value={d.note} onChange={(e) => patch({ note: e.target.value })} placeholder={t(C.optional)} maxLength={1000} />
            </section>
          </div>

          <div className="space-y-3 rounded-b-xl border-t bg-muted/30 p-4 max-lg:sticky max-lg:bottom-0 max-lg:bg-card max-lg:shadow-[0_-4px_12px_rgb(0_0_0/0.06)]">
            <dl className="space-y-1 text-sm">
              {discount > 0 && <>
                <div className="flex justify-between text-muted-foreground"><dt>{t(SA.subtotal)}</dt><dd className="num">{money(subtotal)}</dd></div>
                <div className="flex justify-between text-muted-foreground"><dt>{t(SA.discount)}</dt><dd className="num">− {money(discount)}</dd></div>
              </>}
              <div className="flex items-baseline justify-between"><dt className="font-semibold">{t(SA.total)}</dt><dd className="num text-2xl font-bold tracking-tight">{money(total)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">{t(SA.paid)}</dt><dd className={cn('num font-medium', over && 'text-destructive')}>{money(paid)}</dd></div>
              {due > 0 && <div className="flex justify-between font-semibold text-destructive"><dt>{t(SA.due)}</dt><dd className="num">{money(due)}</dd></div>}
            </dl>
            {over && <p className="text-xs font-medium text-destructive">{t(SH.payOverTotal)}</p>}
            {!over && due > 0 && !hasCustomer && <p className="text-xs font-medium text-amber-700 dark:text-amber-400">{t(SH.dueNeedsCustomer)}</p>}
            {d.mode === 'wholesale' && !wsCustomerOk && d.lines.length > 0 && <p className="text-xs font-medium text-amber-700 dark:text-amber-400">{t(SH.wsNeedsCustomer)}</p>}
            <Button type="button" size="lg" className="h-12 w-full text-base" onClick={submit} loading={busy} disabled={!d.lines.length || !d.warehouseId}>
              <CheckCircle2 className="size-5!" />{t(SH.completeSale)}<span className="ml-1 hidden rounded bg-white/20 px-1.5 py-0.5 text-[11px] font-medium sm:inline">F9</span>
            </Button>
          </div>
        </Card>
      </div>

      <Dialog open={!!result} onOpenChange={(o) => { if (!o) newSale(); }} title={t(SH.saleDone)} size="sm"
        footer={result && <>
          <Button variant="outline" onClick={() => openPrint(result.id, 'invoice')}><FileText />{t(SH.printA5)}</Button>
          <Button variant="outline" onClick={() => openPrint(result.id, 'receipt')}><Printer />{t(SH.printReceipt)}</Button>
          <Button onClick={newSale}><Plus />{t(SH.newSaleBtn)}</Button>
        </>}>
        {result && (
          <div className="space-y-4 text-center">
            <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300"><CheckCircle2 className="size-7" /></div>
            <div>
              <p className="num text-lg font-semibold">{result.code}</p>
              {result.customer && <p className="text-sm text-muted-foreground">{result.customer}</p>}
            </div>
            <dl className="mx-auto max-w-56 space-y-1.5 text-left text-sm">
              <div className="flex justify-between"><dt className="text-muted-foreground">{t(SA.total)}</dt><dd className="num font-semibold">{money(result.total)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">{t(SA.paid)}</dt><dd className="num">{money(result.paid)}</dd></div>
              {result.due > 0 && <div className="flex justify-between font-semibold text-destructive"><dt>{t(SA.due)}</dt><dd className="num">{money(result.due)}</dd></div>}
            </dl>
            {result.change > 0 && (
              <div className="rounded-lg bg-emerald-50 px-4 py-3 dark:bg-emerald-950">
                <p className="text-sm text-emerald-800 dark:text-emerald-200">{t(SH.changeToReturn)}</p>
                <p className="num text-3xl font-bold text-emerald-700 dark:text-emerald-300">{money(result.change)}</p>
              </div>
            )}
            <p className="text-xs text-muted-foreground">{t(SH.resultKeys)}</p>
          </div>
        )}
      </Dialog>
    </div>
  );
}


