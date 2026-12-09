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

type Kind = 'adjust' | 'wastage' | 'opening';
const KINDS: { value: Kind; label: string; desc: string; icon: typeof Scale; needsCost?: boolean }[] = [
  { value: 'adjust', label: 'গণনা মিলানো', desc: 'হাতে গুনে যা পেলেন তা লিখুন — পার্থক্য নিজে থেকে হিসাব হবে', icon: Scale },
  { value: 'wastage', label: 'নষ্ট / হারানো', desc: 'মেয়াদ শেষ, ভেঙে যাওয়া, হারানো মাল বাদ দিন', icon: Ban },
  { value: 'opening', label: 'শুরুর stock', desc: 'সিস্টেম চালুর সময় আগে থেকে থাকা মাল, ক্রয় মূল্য সহ', icon: PackagePlus, needsCost: true },
];

const schema = z.object({ warehouseId: z.string().min(1, 'গুদাম বাছুন'), date: z.string().min(1, 'তারিখ দিন'), note: z.string().max(1000) });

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
      if (l.quantity === '') errs[l.key] = { quantity: kind === 'adjust' ? 'গণনার পরিমাণ দিন' : 'পরিমাণ দিন' };
      else if (kind === 'adjust') quantity = diff(l);
      else if (Number(l.quantity) <= 0) errs[l.key] = { quantity: '০-এর বেশি দিন' };
      else quantity = Number(l.quantity);
      if (kind === 'opening' && l.price === '') errs[l.key] = { ...errs[l.key], price: 'ক্রয় মূল্য দিন' };
      return { l, quantity };
    });
    L.setErrors(errs);
    if (!L.lines.length) return toast.error('কমপক্ষে একটা পণ্য দিন');
    if (Object.keys(errs).length) return;
    const send = lines.filter((x) => x.quantity !== 0);
    if (!send.length) return toast.info('গণনা আর stock একই — কিছু বদলানোর নেই');

    try {
      const r = await post<{ code: string }>('/stock/adjustments', {
        type: kind, warehouseId: Number(v.warehouseId), date: v.date, note: v.note || null,
        lines: send.map(({ l, quantity }) => ({ variantId: l.variantId, quantity, unitCost: l.price === '' ? null : Number(l.price) })),
      });
      await invalidate('/stock', '/products', '/dashboard');
      toast.success(`${r.code} — stock হালনাগাদ হয়েছে`);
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
      <PageHeader back="/stock" title="stock ঠিক করুন" description="গণনা মিলানো, নষ্ট মাল বাদ দেওয়া বা শুরুর stock বসানো"
        actions={<Button type="submit" loading={form.formState.isSubmitting}><Save />সংরক্ষণ</Button>} />

      <div className="grid gap-3 sm:grid-cols-3">
        {KINDS.filter((x) => !x.needsCost || canCost).map((x) => (
          <button key={x.value} type="button" onClick={() => { setKind(x.value); L.setErrors({}); }}
            className={cn('flex gap-3 rounded-xl border bg-card p-4 text-left transition', kind === x.value ? 'border-primary ring-2 ring-primary/20' : 'hover:border-primary/40')}>
            <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', kind === x.value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}><x.icon className="size-4" /></span>
            <span><span className="block font-medium">{x.label}</span><span className="mt-0.5 block text-xs text-muted-foreground">{x.desc}</span></span>
          </button>
        ))}
      </div>

      <Card className="mt-5 space-y-5 p-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField form={form} name="warehouseId" label="গুদাম" required options={wh.options} disabled={L.lines.length > 0}
            hint={L.lines.length > 0 ? 'পণ্য সরালে গুদাম বদলাতে পারবেন' : undefined} />
          <DateField form={form} name="date" required />
        </div>

        <Field label="পণ্য যোগ করুন">
          <VariantPicker warehouseId={warehouseId} showCost={canCost} autoFocus onPick={(h) => L.add(lineFromHit(h, kind === 'opening' && h.avgCost ? String(h.avgCost) : ''))} />
        </Field>

        <LinesTable lines={L.lines} onRemove={L.remove} columns={[
          { header: 'এখন আছে', align: 'right', className: 'w-24', cell: (l) => <span className="pt-1.5 inline-block text-muted-foreground">{qty(l.onHand)}</span> },
          {
            header: kind === 'adjust' ? 'গণনায় পাওয়া' : kind === 'wastage' ? 'নষ্টের পরিমাণ' : 'পরিমাণ', align: 'right', className: 'w-36',
            cell: (l) => <><NumberInput id={`qty-${l.key}`} value={l.quantity} onChange={(v) => L.update(l.key, { quantity: v })} invalid={!!L.errors[l.key]?.quantity} suffix={l.unit ?? undefined} /><LineError msg={L.errors[l.key]?.quantity} /></>,
          },
          ...(kind === 'adjust' ? [{
            header: 'পার্থক্য', align: 'right' as const, className: 'w-24',
            cell: (l: typeof L.lines[number]) => { const d = diff(l); return <span className={cn('inline-block pt-1.5 font-semibold', d == null || d === 0 ? 'text-muted-foreground' : d > 0 ? 'text-emerald-600' : 'text-destructive')}>{d == null ? '—' : d > 0 ? `+${qty(d)}` : qty(d)}</span>; },
          }] : []),
          ...(kind === 'wastage' ? [{
            header: 'থাকবে', align: 'right' as const, className: 'w-24',
            cell: (l: typeof L.lines[number]) => { const left = l.onHand - (Number(l.quantity) || 0); return <span className={cn('inline-block pt-1.5', left < 0 && 'text-destructive')}>{qty(left)}</span>; },
          }] : []),
          ...(kind === 'opening' ? [{
            header: 'একক ক্রয় মূল্য', align: 'right' as const, className: 'w-36',
            cell: (l: typeof L.lines[number]) => <><NumberInput value={l.price} prefix="৳" onChange={(v) => L.update(l.key, { price: v })} invalid={!!L.errors[l.key]?.price} /><LineError msg={L.errors[l.key]?.price} /></>,
          }] : []),
        ]} footer={totalCost != null && L.lines.length > 0 ? (
          <tfoot><tr className="border-t bg-muted/40"><td colSpan={4} className="px-3 py-2 text-right text-muted-foreground">মোট মূল্য</td><td className="num px-2 py-2 text-right font-semibold">{money(totalCost)}</td><td /></tr></tfoot>
        ) : undefined} />

        <TextareaField form={form} name="note" label="কারণ / নোট" placeholder={kind === 'wastage' ? 'যেমন: মেয়াদ শেষ, বোতল ভাঙা' : 'ঐচ্ছিক'} rows={2} />
        <p className="text-xs text-muted-foreground">{k.desc}।</p>
      </Card>
    </form>
  );
}
