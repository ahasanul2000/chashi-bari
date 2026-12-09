import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Ban, PackagePlus, Save, Scale } from 'lucide-react';
import { post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useInvalidate, useWarehouses } from '@/lib/queries';
import { cn, money, qty, today } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Button, Card } from '@/components/ui/core';
import { DateField, NumberInput, SelectField, TextareaField, applyServerError, Field } from '@/components/form';
import { VariantPicker } from '@/components/variant-picker';
import { LineError, LinesTable, lineFromHit, useLines } from '@/components/doc-lines';
import { t, zm, type Msg } from '@/i18n';
import { C } from '@/i18n/common';
import { S } from '@/i18n/stock';

type Kind = 'adjust' | 'wastage' | 'opening';
const KINDS: { value: Kind; label: Msg; desc: Msg; icon: typeof Scale; needsCost?: boolean }[] = [
  { value: 'adjust', label: S.kindAdjust, desc: S.kindAdjustDesc, icon: Scale },
  { value: 'wastage', label: S.kindWastage, desc: S.kindWastageDesc, icon: Ban },
  { value: 'opening', label: S.kindOpening, desc: S.kindOpeningDesc, icon: PackagePlus, needsCost: true },
];

const schema = z.object({ warehouseId: z.string().min(1, zm(S.selectWarehouse)), date: z.string().min(1, zm(S.enterDate)), note: z.string().max(1000) });

export default function Adjustment() {
  const nav = useNavigate();
  const { can } = useAuth();
  const invalidate = useInvalidate();
  const canCost = can('products.cost');
  const wh = useWarehouses({ onlyMine: true });
  const [kind, setKind] = useState<Kind>('adjust');
  const L = useLines();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { warehouseId: '', date: today(), note: '' } });
  const warehouseId = form.watch('warehouseId');
  useEffect(() => { if (!form.getValues('warehouseId') && wh.defaultId) form.setValue('warehouseId', wh.defaultId); }, [wh.defaultId, form]);

  const diff = (l: { quantity: string; onHand: number }) => (l.quantity === '' ? null : Math.round((Number(l.quantity) - l.onHand) * 1000) / 1000);

  const submit = form.handleSubmit(async (v) => {
    const errs: Record<string, { quantity?: string; price?: string }> = {};
    const lines = L.lines.map((l) => {
      let quantity: number | null = null;
      if (l.quantity === '') errs[l.key] = { quantity: t(kind === 'adjust' ? S.enterCount : C.enterQty) };
      else if (kind === 'adjust') quantity = diff(l);
      else if (Number(l.quantity) <= 0) errs[l.key] = { quantity: t(S.moreThanZero) };
      else quantity = Number(l.quantity);
      if (kind === 'opening' && l.price === '') errs[l.key] = { ...errs[l.key], price: t(S.enterCost) };
      return { l, quantity };
    });
    L.setErrors(errs);
    if (!L.lines.length) return toast.error(t(C.needOneLine));
    if (Object.keys(errs).length) return;
    const send = lines.filter((x) => x.quantity !== 0);
    if (!send.length) return toast.info(t(S.countSame));

    try {
      const r = await post<{ code: string }>('/stock/adjustments', {
        type: kind, warehouseId: Number(v.warehouseId), date: v.date, note: v.note || null,
        lines: send.map(({ l, quantity }) => ({ variantId: l.variantId, quantity, unitCost: l.price === '' ? null : Number(l.price) })),
      });
      await invalidate('/stock', '/products', '/dashboard');
      toast.success(t(S.stockUpdated(r.code)));
      nav('/stock?tab=movements');
    } catch (e) {
      // সারির ভুল: lines-এ শুধু পাঠানো সারি ছিল, তাই index মিলিয়ে নিতে হয়
      const sentKeys = send.map((x) => x.l.key);
      const placed = sentKeys.length === L.lines.length && L.applyServer(e, 'lines');
      if (!placed) applyServerError(form, e);
    }
  });

  const k = KINDS.find((x) => x.value === kind)!;
  const totalCost = kind === 'opening' ? L.lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.price) || 0), 0) : null;

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader back="/stock" title={t(S.adjustStock)} description={t(S.adjustDesc)}
        actions={<Button type="submit" loading={form.formState.isSubmitting}><Save />{t(C.save)}</Button>} />

      <div className="grid gap-3 sm:grid-cols-3">
        {KINDS.filter((x) => !x.needsCost || canCost).map((x) => (
          <button key={x.value} type="button" onClick={() => { setKind(x.value); L.setErrors({}); }}
            className={cn('flex gap-3 rounded-xl border bg-card p-4 text-left transition', kind === x.value ? 'border-primary ring-2 ring-primary/20' : 'hover:border-primary/40')}>
            <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', kind === x.value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}><x.icon className="size-4" /></span>
            <span><span className="block font-medium">{t(x.label)}</span><span className="mt-0.5 block text-xs text-muted-foreground">{t(x.desc)}</span></span>
          </button>
        ))}
      </div>

      <Card className="mt-5 space-y-5 p-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField form={form} name="warehouseId" label={t(C.warehouse)} required options={wh.options} disabled={L.lines.length > 0}
            hint={L.lines.length > 0 ? t(S.removeToChangeWarehouse) : undefined} />
          <DateField form={form} name="date" required />
        </div>

        <Field label={t(C.addProducts)}>
          <VariantPicker warehouseId={warehouseId} showCost={canCost} autoFocus onPick={(h) => L.add(lineFromHit(h, kind === 'opening' && h.avgCost ? String(h.avgCost) : ''))} />
        </Field>

        <LinesTable lines={L.lines} onRemove={L.remove} columns={[
          { header: t(S.onHandNow), align: 'right', className: 'w-24', cell: (l) => <span className="pt-1.5 inline-block text-muted-foreground">{qty(l.onHand)}</span> },
          {
            header: t(kind === 'adjust' ? S.counted : kind === 'wastage' ? S.wastageQty : C.quantity), align: 'right', className: 'w-36',
            cell: (l) => <><NumberInput id={`qty-${l.key}`} value={l.quantity} onChange={(v) => L.update(l.key, { quantity: v })} invalid={!!L.errors[l.key]?.quantity} suffix={l.unit ?? undefined} /><LineError msg={L.errors[l.key]?.quantity} /></>,
          },
          ...(kind === 'adjust' ? [{
            header: t(S.difference), align: 'right' as const, className: 'w-24',
            cell: (l: typeof L.lines[number]) => { const d = diff(l); return <span className={cn('inline-block pt-1.5 font-semibold', d == null || d === 0 ? 'text-muted-foreground' : d > 0 ? 'text-emerald-600' : 'text-destructive')}>{d == null ? '—' : d > 0 ? `+${qty(d)}` : qty(d)}</span>; },
          }] : []),
          ...(kind === 'wastage' ? [{
            header: t(S.remaining), align: 'right' as const, className: 'w-24',
            cell: (l: typeof L.lines[number]) => { const left = l.onHand - (Number(l.quantity) || 0); return <span className={cn('inline-block pt-1.5', left < 0 && 'text-destructive')}>{qty(left)}</span>; },
          }] : []),
          ...(kind === 'opening' ? [{
            header: t(S.unitPurchaseCost), align: 'right' as const, className: 'w-36',
            cell: (l: typeof L.lines[number]) => <><NumberInput value={l.price} prefix="৳" onChange={(v) => L.update(l.key, { price: v })} invalid={!!L.errors[l.key]?.price} /><LineError msg={L.errors[l.key]?.price} /></>,
          }] : []),
        ]} footer={totalCost != null && L.lines.length > 0 ? (
          <tfoot><tr className="border-t bg-muted/40"><td colSpan={4} className="px-3 py-2 text-right text-muted-foreground">{t(S.totalValue)}</td><td className="num px-2 py-2 text-right font-semibold">{money(totalCost)}</td><td /></tr></tfoot>
        ) : undefined} />

        <TextareaField form={form} name="note" label={t(S.reasonNote)} placeholder={t(kind === 'wastage' ? S.wastagePh : C.optional)} rows={2} />
        <p className="text-xs text-muted-foreground">{t(k.desc)}</p>
      </Card>
    </form>
  );
}
