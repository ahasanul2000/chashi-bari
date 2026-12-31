import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, ChevronDown, Copy, ExternalLink, PackageCheck, RefreshCw, Send, XCircle } from 'lucide-react';
import { errMsg, get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useCourierOptions, useInvalidate } from '@/lib/queries';
import type { AreaLevel, AreaPick, CourierEventRow, CourierLocation, Order, RefreshResult, SendPrepare, SendResult, SyncResult } from '@/lib/types';
import { cn, dateTime, money } from '@/lib/utils';
import { Badge, Button, Skeleton, Textarea, Tip } from '@/components/ui/core';
import { Dialog, Select, useConfirm } from '@/components/ui/overlay';
import { Combobox } from '@/components/ui/combobox';
import { Field, NumberInput } from '@/components/form';
import { Code, Muted } from '@/components/common';
import { ORDER_INVALIDATE, Warn } from './dialogs';
import { getLang, t, type Msg } from '@/i18n';
import { C } from '@/i18n/common';
import { CR } from '@/i18n/courier';

const INVALIDATE = [...ORDER_INVALIDATE, '/couriers'];
const lvLabel = (l: AreaLevel) => (getLang() === 'bn' ? l.label[0] : l.label[1]);
const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => toast.success(t(CR.copied)), () => toast.error(t(C.genericError)));

/** API আছে এমন courier account (Steadfast/Pathao/RedX) */
export function useApiCouriers() {
  const q = useCourierOptions();
  const list = q.list.filter((c) => c.hasApi);
  const def = list.find((c) => c.isDefault) ?? list[0];
  return { ...q, list, defaultId: def ? String(def.id) : '', options: list.map((c) => ({ value: String(c.id), label: c.name })) };
}

/** Customer-এর জন্য courier-এর tracking পাতা */
export function trackingUrl(o: Pick<Order, 'courier' | 'trackingCode' | 'consignmentId' | 'customerPhone' | 'courierMeta'>) {
  const p = o.courier?.provider;
  // Steadfast parcel তৈরির সময় নিজে link দেয় (code থেকে বানানো যায় না)
  if (o.courierMeta?.trackingLink) return o.courierMeta.trackingLink;
  if (p === 'pathao' && (o.consignmentId || o.trackingCode)) {
    return `https://merchant.pathao.com/tracking?consignment_id=${encodeURIComponent(o.consignmentId ?? o.trackingCode!)}${o.customerPhone ? `&phone=${encodeURIComponent(o.customerPhone)}` : ''}`;
  }
  if (p === 'redx' && o.trackingCode) return `https://redx.com.bd/track-parcel/?trackingId=${encodeURIComponent(o.trackingCode)}`;
  return null;
}

/** courier-এর কাঁচা status → পড়ার মত: "partial_delivered" → "Partial delivered" */
export const prettyStatus = (s: string | null | undefined) => {
  if (!s) return '';
  const x = s.replace(/[_-]+/g, ' ').trim();
  return x.charAt(0).toUpperCase() + x.slice(1);
};

/** কাঁচা status দেখে রং: delivered সবুজ, ফেরত/বাতিল লাল, আটকে/আংশিক হলুদ */
export const statusTone = (s: string | null | undefined): 'green' | 'red' | 'amber' | 'blue' => {
  const x = (s ?? '').toLowerCase();
  if (/partial|hold|review/.test(x)) return 'amber';
  if (/deliver/.test(x) && !/progress|transit|pending/.test(x)) return 'green';
  if (/return|cancel/.test(x)) return 'red';
  return 'blue';
};

const pickEmpty = (p: AreaPick | null | undefined) => !p || Object.values(p).every((v) => !v);
const missingRequired = (levels: AreaLevel[], p: AreaPick | null | undefined) => levels.filter((l) => l.required && !p?.[l.key]);

/* ───────── এলাকা বাছাই (Pathao: শহর → zone → এলাকা; RedX: এলাকা) ───────── */
function LevelPicker({ courierId, level, parentId, parentLabel, value, onChange, invalid, compact, id }: {
  courierId: number; level: AreaLevel; parentId?: string | number | null; parentLabel?: string; value: { id: number | string; name: string } | null | undefined;
  onChange: (v: { id: number | string; name: string } | null) => void; invalid?: boolean; compact?: boolean; id?: string;
}) {
  const needsParent = !!level.parent;
  const enabled = !needsParent || parentId != null;
  const params: Record<string, unknown> = { level: level.key };
  if (level.parent && parentId != null) params[level.parent] = parentId;
  const q = useQuery({
    queryKey: ['/couriers/locations', courierId, level.key, parentId ?? null],
    queryFn: () => get<CourierLocation[]>(`/couriers/${courierId}/locations`, params),
    enabled, staleTime: 30 * 60_000, retry: 1,
  });
  const options = useMemo(() => {
    const o = (q.data ?? []).map((l) => ({ value: String(l.id), label: l.name, hint: l.extra?.district ? String(l.extra.district) : undefined }));
    // আগে থেকে বসানো (মনে রাখা) এলাকা তালিকা আসার আগেও দেখাক
    if (value && !o.some((x) => x.value === String(value.id))) o.unshift({ value: String(value.id), label: value.name, hint: undefined });
    return o;
  }, [q.data, value]);
  if (q.isError) {
    return (
      <div className="flex items-center gap-2 text-xs text-destructive">
        {t(CR.areasLoadError)}<Button type="button" variant="link" size="sm" className="h-auto text-xs" onClick={() => q.refetch()}>{t(CR.retry)}</Button>
      </div>
    );
  }
  return (
    <Combobox id={id} value={value ? String(value.id) : ''} options={options} clearable={!level.required} invalid={invalid}
      disabled={!enabled} className={cn(compact && 'h-8 text-[13px]')}
      placeholder={!enabled ? t(CR.pickParentFirst(parentLabel ?? '')) : q.isLoading ? t(CR.loadingAreas) : lvLabel(level)}
      searchPlaceholder={t(CR.searchArea)}
      onChange={(v) => {
        if (!v) return onChange(null);
        const l = q.data?.find((x) => String(x.id) === v);
        onChange(l ? { id: l.id, name: l.name } : value ?? null);
      }} />
  );
}

/** সব level একসাথে; উপরেরটা বদলালে নিচেরগুলো মুছে যায় */
export function AreaPicker({ courierId, levels, value, onChange, showErrors, compact, labels = true }: {
  courierId: number; levels: AreaLevel[]; value: AreaPick | null; onChange: (v: AreaPick) => void; showErrors?: boolean; compact?: boolean; labels?: boolean;
}) {
  const base = useId();
  const set = (key: string, v: { id: number | string; name: string } | null) => {
    const next: AreaPick = { ...(value ?? {}), [key]: v };
    // এর নিচের (child) level মুছে দাও
    let k: string | undefined = key;
    while (k) { const child = levels.find((l) => l.parent === k); if (child) next[child.key] = null; k = child?.key; }
    onChange(next);
  };
  return (
    <div className={cn(compact ? 'grid gap-1.5' : 'grid gap-3 sm:grid-cols-3', !compact && levels.length === 1 && 'sm:grid-cols-1')}>
      {levels.map((l) => {
        const parentId = l.parent ? value?.[l.parent]?.id ?? null : null;
        const invalid = !!showErrors && l.required && !value?.[l.key];
        const parent = l.parent ? levels.find((x) => x.key === l.parent) : undefined;
        const picker = <LevelPicker id={`${base}-${l.key}`} courierId={courierId} level={l} parentId={parentId} parentLabel={parent ? lvLabel(parent) : undefined} value={value?.[l.key]} onChange={(v) => set(l.key, v)} invalid={invalid} compact={compact} />;
        if (!labels) return <div key={l.key} aria-label={lvLabel(l)}>{picker}</div>;
        return (
          <Field key={l.key} label={lvLabel(l)} htmlFor={`${base}-${l.key}`} required={l.required} error={invalid ? t(CR.areaRequired(lvLabel(l))) : undefined}>
            {picker}
          </Field>
        );
      })}
    </div>
  );
}

function usePrepare(courierId: string, ids: number[], enabled: boolean) {
  return useQuery({
    queryKey: ['courier-prepare', courierId, ids.join(',')],
    queryFn: () => post<SendPrepare>('/couriers/prepare', { courierId: Number(courierId), ids }),
    enabled: enabled && !!courierId && ids.length > 0, staleTime: 0, gcTime: 0, retry: false,
  });
}

const gramsOk = (v: string) => { const n = Number(v); return Number.isFinite(n) && n >= 1 && n <= 100000; };
const kg = (g: string) => (Number(g) > 0 ? (Math.round(Number(g) / 10) / 100).toString() : '');

/* ───────── একটা অর্ডার পাঠানো ───────── */
export function SendDialog({ order: o, open, onOpenChange, preferredId }: { order: Order; open: boolean; onOpenChange: (v: boolean) => void; preferredId?: string }) {
  const couriers = useApiCouriers();
  const invalidate = useInvalidate();
  const [courierId, setCourierId] = useState('');
  const [weight, setWeight] = useState('');
  const [pick, setPick] = useState<AreaPick | null>(null);
  const [note, setNote] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cId = useId(); const wId = useId(); const nId = useId();
  useEffect(() => {
    if (!open) return;
    setCourierId(preferredId || couriers.defaultId); setNote(''); setErr(null); setShowErrors(false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && !courierId && couriers.defaultId) setCourierId(couriers.defaultId); }, [open, courierId, couriers.defaultId]);
  const prep = usePrepare(courierId, [o.id], open);
  const row = prep.data?.rows[0];
  const levels = prep.data?.areaLevels ?? [];
  useEffect(() => {
    if (!row) return;
    setWeight(String(row.weightGrams)); setPick(row.area ?? null); setErr(null); setShowErrors(false);
  }, [prep.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const courierName = couriers.list.find((c) => String(c.id) === courierId)?.name ?? '';
  const submit = async () => {
    if (!row || row.problem) return;
    setShowErrors(true);
    if (!gramsOk(weight) || missingRequired(levels, pick).length) return;
    setBusy(true); setErr(null);
    try {
      const r = await post<SendResult>('/couriers/send', {
        courierId: Number(courierId), ids: [o.id], note: note.trim() || null,
        weights: { [o.id]: Math.round(Number(weight)) }, ...(pickEmpty(pick) ? {} : { areas: { [o.id]: pick } }),
      });
      const res = r.results[0];
      if (res?.ok) {
        await invalidate(...INVALIDATE);
        toast.success(t(CR.sentToast(o.code, res.trackingCode ?? res.consignmentId ?? '')));
        onOpenChange(false);
      } else setErr(res?.error ?? t(C.genericError));
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const noApi = !couriers.isLoading && !couriers.list.length;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(CR.sendTitle(o.code))} description={t(CR.sendDesc)}
      footer={<>
        <Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button>
        <Button onClick={submit} loading={busy} disabled={!row || !!row.problem || noApi}><Send />{courierName ? t(CR.sendTo(courierName)) : t(CR.sendBtn)}</Button>
      </>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
        {noApi ? <Warn>{t(CR.noApiCourier)}</Warn> : (
          <Field label={t(CR.apiCourier)} htmlFor={cId} required>
            <Select id={cId} value={courierId} onChange={setCourierId} options={couriers.options} />
          </Field>
        )}
        {prep.isLoading && courierId && <div className="space-y-3" aria-label={t(CR.loadingPrepare)}><Skeleton className="h-14" /><Skeleton className="h-9" /></div>}
        {prep.isError && <Warn>{errMsg(prep.error)}</Warn>}
        {row && (row.problem ? <Warn><b>{t(CR.cannotSend)}:</b> {row.problem}</Warn> : <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg bg-muted/60 px-3 py-2.5">
              <div className="text-xs text-muted-foreground">{t(CR.codLabel)}</div>
              <div className="num mt-0.5 text-lg font-semibold">{money(row.cod)}</div>
            </div>
            <Field label={t(CR.weight)} htmlFor={wId} required error={showErrors && !gramsOk(weight) ? t(CR.weightInvalid) : undefined} hint={kg(weight) ? t(CR.kgX(kg(weight))) : undefined}>
              <NumberInput id={wId} value={weight} onChange={(v) => setWeight(v.replace(/\..*/, ''))} suffix={t(CR.grams)} invalid={showErrors && !gramsOk(weight)} />
            </Field>
          </div>
          {row.address && <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">{row.customerName}</span> · <span className="num">{row.customerPhone}</span><br />{row.address}{row.district ? `, ${row.district}` : ''}</p>}
          {levels.length > 0 && (
            <div className="space-y-1.5">
              <AreaPicker courierId={Number(courierId)} levels={levels} value={pick} onChange={setPick} showErrors={showErrors} />
              {row.area && !pickEmpty(row.area) && <Muted>{t(CR.areaRemembered)}</Muted>}
              {levels.every((l) => !l.required) && <Muted className="block">{t(CR.areaAuto)}</Muted>}
            </div>
          )}
          <Field label={t(CR.noteForCourier)} htmlFor={nId}>
            <Textarea id={nId} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t(CR.noteForCourierPh)} maxLength={250} className="min-h-14" />
          </Field>
        </>)}
        {err && <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"><XCircle className="mt-0.5 size-4 shrink-0" /><span>{err}</span></div>}
        {err && <Muted className="block">{t(CR.apiDownHint)}</Muted>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/* ───────── অনেক অর্ডার একসাথে ───────── */
type RowEdit = { weight: string; pick: AreaPick | null };
export function BulkSendDialog({ ids, onClose }: { ids: number[] | null; onClose: (sentAny: boolean) => void }) {
  const couriers = useApiCouriers();
  const invalidate = useInvalidate();
  const open = !!ids;
  const [courierId, setCourierId] = useState('');
  const [edits, setEdits] = useState<Record<number, RowEdit>>({});
  const [results, setResults] = useState<Record<number, SendResult['results'][number]>>({});
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const cId = useId();
  useEffect(() => { if (open) { setCourierId(couriers.defaultId); setResults({}); setShowErrors(false); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && !courierId && couriers.defaultId) setCourierId(couriers.defaultId); }, [open, courierId, couriers.defaultId]);
  const prep = usePrepare(courierId, ids ?? [], open);
  const rows = useMemo(() => prep.data?.rows ?? [], [prep.data]);
  const levels = prep.data?.areaLevels ?? [];
  useEffect(() => {
    setEdits(Object.fromEntries(rows.map((r) => [r.id, { weight: String(r.weightGrams), pick: r.area ?? null }])));
    setResults({}); setShowErrors(false);
  }, [rows]);

  const sentOk = (id: number) => !!results[id]?.ok;
  const sendable = rows.filter((r) => !r.problem && !sentOk(r.id));
  const blocked = rows.filter((r) => r.problem);
  const bad = sendable.filter((r) => missingRequired(levels, edits[r.id]?.pick).length > 0 || !gramsOk(edits[r.id]?.weight ?? ''));
  const okCount = Object.values(results).filter((r) => r.ok).length;
  const failCount = Object.values(results).filter((r) => !r.ok).length;
  const setEdit = (id: number, p: Partial<RowEdit>) => setEdits((e) => ({ ...e, [id]: { ...e[id], ...p } }));

  const submit = async () => {
    if (!sendable.length) return;
    setShowErrors(true);
    if (bad.length) { toast.error(t(CR.needAreaX(bad.length))); document.querySelector('[data-bulk-bad]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    setBusy(true);
    try {
      const areas: Record<number, AreaPick> = {}; const weights: Record<number, number> = {};
      for (const r of sendable) {
        const e = edits[r.id];
        if (e && !pickEmpty(e.pick)) areas[r.id] = e.pick!;
        weights[r.id] = Math.round(Number(e?.weight || r.weightGrams));
      }
      const res = await post<SendResult>('/couriers/send', { courierId: Number(courierId), ids: sendable.map((r) => r.id), areas, weights });
      setResults((prev) => ({ ...prev, ...Object.fromEntries(res.results.map((x) => [x.id, x])) }));
      await invalidate(...INVALIDATE);
      if (res.done) toast.success(t(CR.bulkSentToast(res.done)));
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const close = () => onClose(okCount > 0);
  const grid = levels.length
    ? 'sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)_4.5rem_7.5rem_minmax(0,1.3fr)_minmax(0,1fr)]'
    : 'sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_4.5rem_7.5rem_minmax(0,1fr)]';
  const noApi = !couriers.isLoading && !couriers.list.length;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && close()} size="xl" dismissible={!busy}
      title={t(CR.bulkTitle(ids?.length ?? 0))} description={t(CR.bulkDesc)}
      footer={<>
        <span className="mr-auto text-sm text-muted-foreground">
          {okCount > 0 && <span className="mr-3 text-emerald-700 dark:text-emerald-400">{t(CR.sentOk)}: <span className="num">{okCount}</span></span>}
          {sendable.length > 0 ? t(CR.readyX(sendable.length)) : rows.length > 0 && okCount > 0 && !sendable.length ? t(CR.allSent) : null}
          {blocked.length > 0 && <span className="ml-3">{t(CR.skippedX(blocked.length))}</span>}
        </span>
        {sendable.length > 0 ? <>
          <Button variant="outline" onClick={close} disabled={busy}>{t(C.cancel)}</Button>
          <Button onClick={submit} loading={busy} disabled={!courierId || prep.isLoading}><Send />{busy ? t(CR.sending) : t(CR.sendN(sendable.length))}</Button>
        </> : <Button onClick={close}>{okCount ? t(CR.done) : t(C.close)}</Button>}
      </>}>
      <div className="space-y-4">
        {noApi ? <Warn>{t(CR.noApiCourier)}</Warn> : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t(CR.apiCourier)} htmlFor={cId} required>
              <Select id={cId} value={courierId} onChange={setCourierId} options={couriers.options} disabled={busy || okCount > 0} />
            </Field>
            {levels.length > 0 && levels.every((l) => !l.required) && <Muted className="self-end pb-2">{t(CR.areaAuto)}</Muted>}
          </div>
        )}
        {prep.isLoading && courierId && <div className="space-y-2">{Array.from({ length: Math.min(ids?.length ?? 3, 5) }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>}
        {prep.isError && <Warn>{errMsg(prep.error)}</Warn>}
        {rows.length > 0 && !sendable.length && !okCount && <Warn>{t(CR.nothingToSend)}</Warn>}
        {showErrors && bad.length > 0 && <Warn>{t(CR.needAreaX(bad.length))}</Warn>}
        {failCount > 0 && <Warn>{t(CR.bulkFailedX(failCount))}</Warn>}
        {rows.length > 0 && (
          <div className="relative max-h-[55vh] overflow-y-auto rounded-lg border" role="table" aria-label={t(CR.bulkSend)}>
            {/* বড় পর্দায় টেবিলের মত, মোবাইলে প্রতিটা অর্ডার আলাদা card */}
            <div role="row" className={cn('sticky top-0 z-10 hidden gap-3 bg-muted px-3 py-2 text-[13px] font-medium text-muted-foreground sm:grid', grid)}>
              <span role="columnheader">{t(CR.colOrder)}</span>
              <span role="columnheader">{t(CR.colAddress)}</span>
              <span role="columnheader" className="text-right">COD</span>
              <span role="columnheader">{t(CR.weight)}</span>
              {levels.length > 0 && <span role="columnheader">{t(CR.colArea)}</span>}
              <span role="columnheader">{t(CR.colResult)}</span>
            </div>
            {rows.map((r) => {
              const res = results[r.id];
              const e = edits[r.id];
              const locked = !!r.problem || !!res?.ok || busy;
              const isBad = showErrors && bad.includes(r);
              return (
                <div role="row" key={r.id} data-bulk-bad={isBad || undefined}
                  className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 border-t px-3 py-2.5 text-sm first:border-t-0 sm:first:border-t', grid, r.problem && 'bg-muted/40 text-muted-foreground', res?.ok && 'bg-emerald-50/60 dark:bg-emerald-950/20', isBad && 'bg-destructive/5')}>
                  <div role="cell" className="min-w-0">
                    <Code>{r.code}</Code>
                    <div className="mt-1 truncate font-medium">{r.customerName ?? '—'}</div>
                    <Muted className="num">{r.customerPhone}</Muted>
                  </div>
                  <div role="cell" className="col-span-2 row-start-2 min-w-0 sm:col-span-1 sm:row-start-auto"><span className="line-clamp-2 text-[13px]">{r.address}{r.district ? `, ${r.district}` : ''}</span></div>
                  <div role="cell" className="num col-start-2 row-start-1 whitespace-nowrap text-right font-medium sm:col-start-auto sm:row-start-auto">{money(r.cod)}</div>
                  <div role="cell" className="col-span-2 sm:col-span-1">
                    {r.problem ? <Muted className="num">{r.weightGrams} {t(CR.grams)}</Muted> : (
                      <label className="flex items-center gap-2"><span className="w-14 shrink-0 text-xs text-muted-foreground sm:sr-only">{t(CR.weight)}</span><span className="sr-only">{r.code}</span>
                        <NumberInput value={e?.weight ?? ''} onChange={(v) => setEdit(r.id, { weight: v.replace(/\..*/, '') })} suffix={t(CR.grams)} className="w-full max-w-40 [&_input]:h-8" disabled={locked} invalid={showErrors && !gramsOk(e?.weight ?? '')} />
                      </label>
                    )}
                  </div>
                  {levels.length > 0 && (
                    <div role="cell" className="col-span-2 min-w-0 sm:col-span-1">
                      {r.problem ? <Muted className="hidden sm:inline">—</Muted> : locked ? <span className="text-[13px]">{levels.map((l) => e?.pick?.[l.key]?.name).filter(Boolean).join(' › ') || '—'}</span> : (
                        <AreaPicker courierId={Number(courierId)} levels={levels} value={e?.pick ?? null} onChange={(p) => setEdit(r.id, { pick: p })} showErrors={showErrors} compact labels={false} />
                      )}
                      {!r.problem && !locked && r.area && !pickEmpty(r.area) && <Muted className="mt-1 block text-[11px]">{t(CR.areaRemembered)}</Muted>}
                    </div>
                  )}
                  <div role="cell" className="col-span-2 break-words text-[13px] sm:col-span-1">
                    {res?.ok ? (
                      <div className="flex items-start gap-1.5 text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="mt-0.5 size-4 shrink-0" /><div><div className="font-medium">{t(CR.sentOk)}</div><span className="num text-xs">{res.trackingCode}</span></div></div>
                    ) : res ? (
                      <div className="flex items-start gap-1.5 text-destructive"><XCircle className="mt-0.5 size-4 shrink-0" /><span className="min-w-0">{res.error}</span></div>
                    ) : r.problem ? (
                      <div className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" /><span className="min-w-0">{r.problem}</span></div>
                    ) : isBad ? <span className="text-destructive">{missingRequired(levels, e?.pick).map((l) => t(CR.areaRequired(lvLabel(l)))).join(', ') || t(CR.weightInvalid)}</span>
                      : <Muted className="hidden sm:inline">{t(CR.ready)}</Muted>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/* ───────── Order sheet: courier-এর খবর ───────── */
const SRC: Record<CourierEventRow['source'], Msg> = { api: CR.srcApi, webhook: CR.srcWebhook, poll: CR.srcPoll, manual: CR.srcManual };
const ACT: Record<string, { label: Msg; tone: 'green' | 'amber' | 'red' | 'blue' | 'neutral' }> = {
  shipped: { label: CR.actShipped, tone: 'blue' }, delivered: { label: CR.actDelivered, tone: 'green' }, returned: { label: CR.actReturned, tone: 'red' },
  alert: { label: CR.actAlert, tone: 'amber' }, charge: { label: CR.actCharge, tone: 'blue' }, error: { label: CR.actError, tone: 'red' }, no_order: { label: CR.actNoOrder, tone: 'neutral' },
};

export function useRefresh(o: Order) {
  return useAction(() => post<RefreshResult>(`/couriers/refresh/${o.id}`), {
    invalidate: INVALIDATE,
    onSuccess: (r) => {
      if (r.action === 'delivered') toast.success(t(CR.becameDelivered));
      else if (r.action === 'returned') toast.success(t(CR.becameReturned));
      else if (r.courierAlert) toast.warning(r.courierAlert);
      else toast.success(t(CR.refreshedX(r.courierMessage || prettyStatus(r.courierStatus) || t(CR.refreshed))));
    },
  });
}

/** API দিয়ে পাঠানো অর্ডারের status, tracking link, ইতিহাস */
export function CourierLive({ o }: { o: Order }) {
  const { can } = useAuth();
  const [showHist, setShowHist] = useState(false);
  const refresh = useRefresh(o);
  const url = trackingUrl(o);
  const ev = useQuery({ queryKey: ['/couriers/events', o.id], queryFn: () => get<CourierEventRow[]>('/couriers/events', { orderId: o.id }), enabled: showHist });
  const canRefresh = can('orders.courier') && !!(o.consignmentId || o.trackingCode);
  return (
    <div className="space-y-3 border-t pt-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">{t(CR.courierStatus)}</div>
          {o.courierStatus ? (
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <Badge tone={statusTone(o.courierStatus)}>{prettyStatus(o.courierStatus)}</Badge>
              {o.courierMessage && o.courierMessage.toLowerCase() !== prettyStatus(o.courierStatus).toLowerCase() && <span className="text-sm">{o.courierMessage}</span>}
            </div>
          ) : <div className="mt-0.5 text-sm text-muted-foreground">{t(CR.noStatusYet)}</div>}
          {o.courierStatusAt && <Muted className="num mt-0.5 block">{t(CR.lastUpdate)}: {dateTime(o.courierStatusAt)}</Muted>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {url && <Button asChild variant="outline" size="sm"><a href={url} target="_blank" rel="noopener noreferrer" title={t(CR.trackOpen)}><ExternalLink />{t(CR.track)}</a></Button>}
          {canRefresh && <Button variant="outline" size="sm" onClick={() => refresh.mutate()} loading={refresh.isPending}>{!refresh.isPending && <RefreshCw />}{t(CR.refresh)}</Button>}
        </div>
      </div>
      {o.consignmentId && o.consignmentId !== o.trackingCode && (
        <div className="flex items-center gap-1 text-xs text-muted-foreground">{t(CR.consignment)}: <span className="num font-medium text-foreground">{o.consignmentId}</span>
          <Button variant="ghost" size="icon-sm" className="size-6" onClick={() => copy(o.consignmentId!)} aria-label={`${t(CR.copy)} ${t(CR.consignment)}`}><Copy className="size-3" /></Button>
        </div>
      )}
      <div>
        <button type="button" onClick={() => setShowHist((v) => !v)} aria-expanded={showHist}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
          <ChevronDown className={cn('size-3.5 transition-transform', showHist && 'rotate-180')} />{showHist ? t(CR.hideHistory) : t(CR.showHistory)}
        </button>
        {showHist && (
          <div className="mt-2">
            {ev.isLoading ? <Skeleton className="h-16" /> : ev.isError ? <p className="text-xs text-destructive">{t(CR.historyError)}</p>
              : !ev.data?.length ? <Muted>{t(CR.noHistory)}</Muted> : (
                <ol className="relative ml-1.5 space-y-3 border-l pl-4">
                  {ev.data.map((e) => {
                    const a = e.action ? ACT[e.action] : undefined;
                    return (
                      <li key={e.id} className="relative text-sm">
                        <span className={cn('absolute -left-[1.3rem] top-1.5 size-2 rounded-full ring-4 ring-card', e.error || e.action === 'error' ? 'bg-destructive' : e.action === 'alert' ? 'bg-amber-500' : e.action === 'delivered' ? 'bg-emerald-500' : 'bg-primary')} />
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium">{e.statusLabel ?? prettyStatus(e.rawStatus)}</span>
                          {e.rawStatus && e.statusLabel && <Muted>({e.rawStatus})</Muted>}
                          {a && <Badge tone={a.tone}>{t(a.label)}</Badge>}
                        </div>
                        {e.message && ![e.statusLabel, prettyStatus(e.rawStatus)].some((x) => x && x.toLowerCase() === e.message!.toLowerCase()) && <p className="text-[13px] text-muted-foreground">{e.message}</p>}
                        {e.error && <p className="text-[13px] text-destructive">{e.error}</p>}
                        <Muted className="num block">
                          {dateTime(e.at)} · {t(SRC[e.source] ?? CR.srcApi)}
                          {e.codAmount != null && ` · ${t(CR.codAmountX(money(e.codAmount)))}`}
                          {e.charge != null && ` · ${t(CR.chargeX(money(e.charge)))}`}
                        </Muted>
                      </li>
                    );
                  })}
                </ol>
              )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Courier যা জানিয়েছে তা নিজে থেকে বসানো যায়নি — উপরে বড় করে */
export function CourierAlertBanner({ o, onDeliver }: { o: Order; onDeliver: () => void }) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const refresh = useRefresh(o);
  const clear = useAction(() => post(`/orders/${o.id}/courier-alert/clear`, {}), { invalidate: INVALIDATE, success: t(CR.alertCleared) });
  if (!o.courierAlert) return null;
  const actions: ReactNode[] = [];
  if (o.status === 'shipped' && can('orders.process')) actions.push(<Button key="d" size="sm" onClick={onDeliver}><PackageCheck />{t(CR.openDeliver)}</Button>);
  if (can('orders.courier') && (o.consignmentId || o.trackingCode)) actions.push(<Button key="r" size="sm" variant="outline" onClick={() => refresh.mutate()} loading={refresh.isPending}>{!refresh.isPending && <RefreshCw />}{t(CR.refresh)}</Button>);
  if (can('orders.process')) actions.push(
    <Button key="c" size="sm" variant="ghost" loading={clear.isPending} onClick={async () => {
      if (await confirm({ title: t(CR.markCheckedTitle), description: t(CR.markCheckedDesc), confirmText: t(CR.markChecked) })) clear.mutate();
    }}><CheckCircle2 />{t(CR.markChecked)}</Button>,
  );
  return (
    <div role="alert" className="rounded-lg border border-amber-400/70 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{t(CR.alertTitle)}</div>
          <p className="mt-0.5 break-words text-sm">{o.courierAlert}</p>
          {actions.length > 0 && <div className="mt-2.5 flex flex-wrap gap-2">{actions}</div>}
        </div>
      </div>
    </div>
  );
}

/** পথে থাকা সব parcel-এর খোঁজ এখনই */
export function SyncButton({ courierId }: { courierId?: number }) {
  const sync = useAction(() => post<SyncResult>('/couriers/sync', courierId ? { courierId } : {}), {
    invalidate: INVALIDATE,
    onSuccess: (r) => {
      if (r.busy) return void toast.info(t(CR.syncBusy));
      toast.success(t(CR.syncDone(r.checked, r.changed)), r.errors ? { description: t(CR.syncErrors(r.errors)) } : undefined);
    },
  });
  return (
    <Tip content={t(CR.syncTip)}>
      <Button variant="outline" onClick={() => sync.mutate()} loading={sync.isPending}>{!sync.isPending && <RefreshCw />}{sync.isPending ? t(CR.syncing) : t(CR.syncNow)}</Button>
    </Tip>
  );
}
