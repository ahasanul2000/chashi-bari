import { useEffect, useRef } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { Loader2, Printer, X } from 'lucide-react';
import { errMsg, get } from '@/lib/api';
import { useSetting } from '@/lib/queries';
import type { Order } from '@/lib/types';
import { cn, date, money, qty } from '@/lib/utils';
import { Button } from '@/components/ui/core';
import { Select } from '@/components/ui/overlay';
import { ORDER_STATUS } from '@/components/sales';
import { t } from '@/i18n';
import { OR } from '@/i18n/orders';

type Paper = 'A4' | 'A5' | 'thermal80';
type Kind = 'invoice' | 'label';
interface Business { name: string; phone: string | null; email: string | null; address: string | null; website: string | null; logo: string | null }
interface InvoiceSettings { paperSize: Paper; footerNote: string | null; showSku: boolean; showCustomerPhone: boolean; showLogo: boolean }

const normPaper = (p: string | null): Paper | null => {
  const v = (p ?? '').toLowerCase();
  return v === 'a4' ? 'A4' : v === 'a5' ? 'A5' : v.startsWith('thermal') ? 'thermal80' : null;
};

/** @page + পাতার মাপ; পর্দায় কাগজের মত দেখায় */
function pageCss(kind: Kind, paper: Paper) {
  const page = kind === 'label' ? 'size: 100mm 75mm; margin: 0;'
    : paper === 'thermal80' ? 'size: 80mm auto; margin: 2mm 3mm;'
      : paper === 'A5' ? 'size: A5; margin: 8mm;' : 'size: A4; margin: 12mm;';
  const screenW = kind === 'label' ? '100mm' : paper === 'thermal80' ? '80mm' : paper === 'A5' ? '148mm' : '210mm';
  const screenPad = kind === 'label' ? '4mm' : paper === 'thermal80' ? '3mm' : paper === 'A5' ? '8mm' : '12mm';
  return `
@page { ${page} }
.doc { width: ${screenW}; padding: ${screenPad}; box-sizing: border-box; background: #fff; color: #111; }
.doc-label { height: 75mm; overflow: hidden; }
@media screen { .doc { margin: 0 auto 24px; box-shadow: 0 1px 3px rgba(0,0,0,.12), 0 8px 24px rgba(0,0,0,.08); border-radius: 4px; } }
@media print {
  html, body { background: #fff !important; }
  .print-root { background: #fff !important; padding: 0 !important; }
  .doc { width: auto; padding: 0; margin: 0; box-shadow: none; border-radius: 0; break-after: page; page-break-after: always; }
  .doc:last-child { break-after: auto; page-break-after: auto; }
  .doc-label { width: 100mm; height: 75mm; padding: 4mm; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;
}

export default function PrintOrder() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const ids = (sp.get('ids') ?? id ?? '').split(',').map(Number).filter((x) => x > 0);
  const kind: Kind = sp.get('type') === 'label' ? 'label' : 'invoice';
  const business = useSetting<Business>('business');
  const inv = useSetting<InvoiceSettings>('invoice');
  const paper: Paper = normPaper(sp.get('paper')) ?? inv.data?.paperSize ?? 'A4';
  const queries = useQueries({ queries: ids.map((oid) => ({ queryKey: ['/orders', oid], queryFn: () => get<Order>(`/orders/${oid}`) })) });
  const orders = queries.map((q) => q.data).filter((o): o is Order => !!o);
  const loading = business.isLoading || inv.isLoading || queries.some((q) => q.isLoading);
  const failed = queries.filter((q) => q.error);

  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); n.set(k, v); n.delete('auto'); return n; }, { replace: true });

  useEffect(() => {
    if (orders.length) document.title = orders.length === 1 ? `${orders[0].code} · ${t(kind === 'label' ? OR.label : OR.invoice)}` : `${orders.length} · ${t(kind === 'label' ? OR.label : OR.invoice)}`;
  }, [orders.length, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // auto=1: সব এলে একবার print
  const printed = useRef(false);
  useEffect(() => {
    if (sp.get('auto') !== '1' || printed.current || loading || !orders.length) return;
    printed.current = true;
    const imgs = [...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; }));
    Promise.all(imgs).then(() => setTimeout(() => window.print(), 250));
  }, [loading, orders.length, sp]);

  const close = () => { if (window.opener || history.length <= 1) window.close(); else history.back(); };

  return (
    <div className="print-root min-h-dvh bg-neutral-200/70 pb-10 text-neutral-900 print:bg-white print:pb-0">
      <style>{pageCss(kind, paper)}</style>
      <div className="no-print sticky top-0 z-10 mb-6 border-b bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 px-4 py-2.5">
          <div role="radiogroup" aria-label={t(OR.invoice)} className="inline-flex rounded-lg bg-neutral-100 p-1">
            {(['invoice', 'label'] as Kind[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => set('type', k)}
                className={cn('h-7 rounded-md px-3 text-[13px] font-medium transition', kind === k ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-500 hover:text-neutral-900')}>
                {t(k === 'invoice' ? OR.invoice : OR.label)}
              </button>
            ))}
          </div>
          {kind === 'invoice' && (
            <div className="flex items-center gap-2">
              <span className="text-[13px] text-neutral-500">{t(OR.paper)}</span>
              <Select size="sm" value={paper} onChange={(v) => set('paper', v)} className="w-36" options={[{ value: 'A4', label: 'A4' }, { value: 'A5', label: 'A5' }, { value: 'thermal80', label: t(OR.thermal) }]} />
            </div>
          )}
          {orders.length > 1 && <span className="num text-[13px] text-neutral-500">× {orders.length}</span>}
          <div className="ml-auto flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={close}><X />{t(OR.closeBtn)}</Button>
            <Button size="sm" onClick={() => window.print()} disabled={loading || !orders.length}><Printer />{t(OR.printBtn)}</Button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-24 text-sm text-neutral-500"><Loader2 className="size-4 animate-spin" />{t(OR.printLoading)}</div>
      ) : (
        <>
          {failed.length > 0 && <p className="no-print mx-auto mb-4 max-w-xl rounded-lg bg-red-50 px-3 py-2 text-center text-sm text-red-700">{t(OR.printError)}: {errMsg(failed[0].error)}</p>}
          {orders.map((o) => kind === 'label'
            ? <Label key={o.id} o={o} b={business.data} />
            : paper === 'thermal80'
              ? <Receipt key={o.id} o={o} b={business.data} s={inv.data} />
              : <Invoice key={o.id} o={o} b={business.data} s={inv.data} small={paper === 'A5'} />)}
        </>
      )}
    </div>
  );
}

/* ───────── হিসাব ───────── */
function moneyRows(o: Order) {
  const rows: { label: string; value: number; strong?: boolean; neg?: boolean; big?: boolean }[] = [
    { label: t(OR.subtotal), value: o.subtotal },
    ...(o.deliveryCharge ? [{ label: t(OR.delivery), value: o.deliveryCharge }] : []),
    ...(o.discount ? [{ label: t(OR.discount), value: o.discount, neg: true }] : []),
    { label: t(OR.total), value: o.total, strong: true },
  ];
  if (o.channel === 'online') {
    if (o.paid > 0) rows.push({ label: t(OR.advancePaid), value: o.paid, neg: true });
    if (o.status === 'delivered' || o.status === 'partial') rows.push({ label: t(OR.paid), value: o.finalTotal ?? o.total, strong: true });
    else if (o.status !== 'cancelled' && o.status !== 'returned') rows.push({ label: t(OR.codDue), value: codOf(o), strong: true, big: true });
  } else {
    rows.push({ label: t(OR.paid), value: o.paid });
    if (o.due > 0) rows.push({ label: t(OR.due), value: o.due, strong: true, big: true });
  }
  return rows;
}
const codOf = (o: Order) => (o.status === 'shipped' && o.codAmount != null ? o.codAmount : Math.max(0, Math.round((o.total - o.paid) * 100) / 100));
const itemName = (i: NonNullable<Order['items']>[number]) => `${i.variant.productName}${i.variant.name ? ` — ${i.variant.name}` : ''}`;

/* ───────── A4 / A5 invoice ───────── */
function Invoice({ o, b, s, small }: { o: Order; b?: Business; s?: InvoiceSettings; small?: boolean }) {
  const showLogo = s?.showLogo !== false && !!b?.logo;
  return (
    <article className={cn('doc flex flex-col', small ? 'text-[11px]' : 'text-[13px]')}>
      <header className="flex items-start justify-between gap-6 border-b-2 border-neutral-800 pb-4">
        <div className="flex min-w-0 items-start gap-3">
          {showLogo && <img src={b!.logo!} alt="" className={cn('shrink-0 object-contain', small ? 'size-12' : 'size-16')} />}
          <div className="min-w-0">
            <div className={cn('font-bold leading-tight', small ? 'text-base' : 'text-xl')}>{b?.name || 'Chashi Bari'}</div>
            {b?.address && <div className="mt-0.5 whitespace-pre-line text-neutral-600">{b.address}</div>}
            <div className="num mt-0.5 text-neutral-600">{[b?.phone, b?.email, b?.website].filter(Boolean).join(' · ')}</div>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className={cn('font-bold uppercase tracking-wider text-neutral-800', small ? 'text-base' : 'text-2xl')}>{t(o.channel === 'online' ? OR.invTitle : OR.receiptTitle)}</div>
          <div className="num mt-1 font-semibold">{o.code}</div>
          <div className="num text-neutral-600">{date(o.saleDate ?? o.date)}</div>
        </div>
      </header>

      <section className="mt-4 flex flex-wrap justify-between gap-4">
        <div className="min-w-0 max-w-[60%]">
          <div className="text-[0.85em] font-semibold uppercase tracking-wide text-neutral-500">{t(OR.billTo)}</div>
          <div className="mt-1 font-semibold">{o.customerName ?? o.customer?.name ?? '—'}</div>
          {s?.showCustomerPhone !== false && o.customerPhone && <div className="num">{o.customerPhone}</div>}
          {(o.address || o.district) && <div className="whitespace-pre-line text-neutral-700">{[o.address, o.district].filter(Boolean).join(', ')}</div>}
        </div>
        {o.channel === 'online' && o.trackingCode && (
          <div className="text-right">
            <div className="text-[0.85em] font-semibold uppercase tracking-wide text-neutral-500">{o.courier?.name ?? t(OR.tracking)}</div>
            <div className="num mt-1 font-medium">{o.trackingCode}</div>
          </div>
        )}
      </section>

      <table className="mt-5 w-full border-collapse">
        <thead>
          <tr className="border-y border-neutral-300 bg-neutral-100 text-left text-[0.9em] text-neutral-600">
            <th className="w-8 px-2 py-1.5 font-semibold">{t(OR.sl)}</th>
            <th className="px-2 py-1.5 font-semibold">{t(OR.items)}</th>
            <th className="px-2 py-1.5 text-right font-semibold">{t(OR.qtyShort)}</th>
            <th className="px-2 py-1.5 text-right font-semibold">{t(OR.price)}</th>
            <th className="px-2 py-1.5 text-right font-semibold">{t(OR.total)}</th>
          </tr>
        </thead>
        <tbody>
          {o.items?.map((i, k) => (
            <tr key={i.id} className="break-inside-avoid border-b border-neutral-200 align-top">
              <td className="num px-2 py-1.5 text-neutral-500">{k + 1}</td>
              <td className="px-2 py-1.5">
                <div className="font-medium">{itemName(i)}</div>
                {s?.showSku && <div className="num text-[0.85em] text-neutral-500">{i.variant.sku}</div>}
                {i.returnedQty > 0 && <div className="text-[0.85em] text-neutral-500">{t(OR.returnedX(qty(i.returnedQty)))}</div>}
              </td>
              <td className="num px-2 py-1.5 text-right">{qty(i.quantity)}</td>
              <td className="num px-2 py-1.5 text-right">{money(i.unitPrice)}</td>
              <td className="num px-2 py-1.5 text-right font-medium">{money(i.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 flex justify-end">
        <dl className={cn('space-y-1', small ? 'w-56' : 'w-72')}>
          {moneyRows(o).map((r, k) => (
            <div key={k} className={cn('flex justify-between gap-4', r.strong && 'border-t border-neutral-300 pt-1 font-semibold', r.big && 'rounded bg-neutral-900 px-2 py-1.5 text-white')}>
              <dt>{r.label}</dt><dd className={cn('num', r.big && 'text-[1.15em]')}>{r.neg ? '− ' : ''}{money(r.value)}</dd>
            </div>
          ))}
        </dl>
      </div>

      {o.note && o.channel === 'online' && <p className="mt-4 whitespace-pre-line text-neutral-600">{o.note}</p>}
      <footer className="mt-auto pt-8 text-center">
        <p className="text-neutral-700">{s?.footerNote || t(OR.thanks)}</p>
        <p className="mt-2 text-[10px] text-neutral-400">{t(OR.printedBy)}</p>
      </footer>
    </article>
  );
}

/* ───────── 80mm রসিদ ───────── */
function Receipt({ o, b, s }: { o: Order; b?: Business; s?: InvoiceSettings }) {
  const showLogo = s?.showLogo !== false && !!b?.logo;
  const dash = <div className="my-1.5 border-t border-dashed border-neutral-500" />;
  return (
    <article className="doc font-mono text-[11px] leading-snug">
      <header className="text-center">
        {showLogo && <img src={b!.logo!} alt="" className="mx-auto mb-1 size-12 object-contain grayscale" />}
        <div className="font-sans text-sm font-bold">{b?.name || 'Chashi Bari'}</div>
        {b?.address && <div className="whitespace-pre-line">{b.address}</div>}
        {b?.phone && <div>{b.phone}</div>}
      </header>
      {dash}
      <div className="flex justify-between"><span>{o.code}</span><span>{date(o.saleDate ?? o.date)}</span></div>
      {(o.customerName || o.customer) && <div className="font-sans font-semibold">{o.customerName ?? o.customer?.name}</div>}
      {s?.showCustomerPhone !== false && o.customerPhone && <div>{o.customerPhone}</div>}
      {o.channel === 'online' && o.address && <div className="whitespace-pre-line font-sans">{[o.address, o.district].filter(Boolean).join(', ')}</div>}
      {dash}
      {o.items?.map((i) => (
        <div key={i.id} className="mb-1 break-inside-avoid">
          <div className="font-sans">{itemName(i)}{s?.showSku ? ` (${i.variant.sku})` : ''}</div>
          <div className="flex justify-between"><span>{qty(i.quantity)} × {money(i.unitPrice)}</span><span>{money(i.lineTotal)}</span></div>
        </div>
      ))}
      {dash}
      {moneyRows(o).map((r, k) => (
        <div key={k} className={cn('flex justify-between', r.strong && 'font-bold', r.big && 'text-[13px]')}>
          <span className="font-sans">{r.label}</span><span>{r.neg ? '-' : ''}{money(r.value)}</span>
        </div>
      ))}
      {dash}
      <p className="text-center font-sans">{s?.footerNote || t(OR.thanks)}</p>
      <p className="mt-1 text-center text-[9px] text-neutral-500">{t(OR.printedBy)}</p>
    </article>
  );
}

/* ───────── Courier label 100×75mm ───────── */
function Label({ o, b }: { o: Order; b?: Business }) {
  const closed = ['delivered', 'partial', 'returned', 'cancelled'].includes(o.status);
  const cod = closed ? 0 : codOf(o);
  const count = o.items?.reduce((s, i) => s + i.quantity, 0) ?? o.itemCount ?? 0;
  return (
    <article className="doc doc-label text-[11px] leading-tight">
      <div className="flex h-full flex-col rounded-[2mm] border-2 border-neutral-900">
        <div className="flex items-center justify-between gap-2 border-b-2 border-neutral-900 px-2 py-1">
          <span className="num text-sm font-bold">{o.code}</span>
          <span className="num truncate text-[10px]">{o.courier?.name ?? ''}{o.trackingCode ? ` · ${o.trackingCode}` : ''}</span>
        </div>
        <div className="flex min-h-0 flex-1 gap-2 px-2 py-1.5">
          <div className="min-w-0 flex-1">
            <div className="text-[9px] font-semibold uppercase tracking-wide text-neutral-500">{t(OR.to)}</div>
            <div className="truncate text-[17px] font-bold leading-tight">{o.customerName ?? o.customer?.name ?? '—'}</div>
            <div className="num text-[15px] font-bold">{o.customerPhone}</div>
            <div className="mt-0.5 line-clamp-4 text-[12px] leading-snug">{o.address}</div>
            {o.district && <div className="text-[12px] font-semibold uppercase">{o.district}</div>}
          </div>
          <div className="flex w-[30mm] shrink-0 flex-col items-center justify-center rounded-[1.5mm] border-2 border-neutral-900 text-center">
            {cod > 0 ? <>
              <div className="text-[10px] font-semibold">COD</div>
              <div className="num text-[18px] font-black leading-none">{money(cod).replace('৳ ', '৳')}</div>
            </> : <div className="px-1 text-[10px] font-semibold">{closed && ORDER_STATUS[o.status] ? t(ORDER_STATUS[o.status].label) : t(OR.paidNoCod)}</div>}
          </div>
        </div>
        <div className="flex items-end justify-between gap-2 border-t border-neutral-400 px-2 py-1 text-[9.5px]">
          <div className="min-w-0">
            <span className="text-neutral-500">{t(OR.from)}: </span>
            <span className="font-semibold">{b?.name || 'Chashi Bari'}</span>{b?.phone && <span className="num"> · {b.phone}</span>}
          </div>
          <div className="num shrink-0 text-right">{t(OR.itemsCount(count))} · {date(o.date)}</div>
        </div>
      </div>
    </article>
  );
}
