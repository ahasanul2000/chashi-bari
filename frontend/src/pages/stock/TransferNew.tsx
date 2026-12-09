import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { ArrowRight, Send } from 'lucide-react';
import { post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useInvalidate, useWarehouses } from '@/lib/queries';
import { cn, qty, today } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Button, Card } from '@/components/ui/core';
import { CheckboxField, DateField, Field, NumberInput, SelectField, TextareaField, applyServerError } from '@/components/form';
import { VariantPicker } from '@/components/variant-picker';
import { LineError, LinesTable, lineFromHit, useLines } from '@/components/doc-lines';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { S } from '@/i18n/stock';

const schema = z.object({
  fromWarehouseId: z.string().min(1, zm(S.selectFrom)),
  toWarehouseId: z.string().min(1, zm(S.selectTo)),
  date: z.string().min(1, zm(S.enterDate)),
  note: z.string().max(1000),
  receiveNow: z.boolean(),
}).refine((v) => v.fromWarehouseId !== v.toWarehouseId, { path: ['toWarehouseId'], ...zm(S.sameWarehouse) });

export default function TransferNew() {
  const nav = useNavigate();
  const { can, me } = useAuth();
  const invalidate = useInvalidate();
  const mine = useWarehouses({ onlyMine: true });
  const all = useWarehouses();
  const L = useLines();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { fromWarehouseId: '', toWarehouseId: '', date: today(), note: '', receiveNow: false } });
  const from = form.watch('fromWarehouseId');
  const to = form.watch('toWarehouseId');
  useEffect(() => { if (!form.getValues('fromWarehouseId') && mine.defaultId) form.setValue('fromWarehouseId', mine.defaultId); }, [mine.defaultId, form]);
  const canReceiveTo = can('transfers.receive') && (!me?.warehouseIds || me.warehouseIds.includes(Number(to)));

  const submit = form.handleSubmit(async (v) => {
    if (!L.lines.length) return toast.error(t(C.needOneLine));
    const errs: Record<string, { quantity?: string }> = {};
    for (const l of L.lines) {
      const q = Number(l.quantity);
      if (!l.quantity || q <= 0) errs[l.key] = { quantity: t(C.enterQty) };
      else if (q > l.onHand) errs[l.key] = { quantity: t(S.inWarehouse(qty(l.onHand))) };
    }
    L.setErrors(errs);
    if (Object.keys(errs).length) return;
    try {
      const r = await post<{ id: number; code: string }>('/transfers', {
        fromWarehouseId: Number(v.fromWarehouseId), toWarehouseId: Number(v.toWarehouseId), date: v.date, note: v.note || null,
        receiveNow: v.receiveNow && canReceiveTo, items: L.lines.map((l) => ({ variantId: l.variantId, quantity: Number(l.quantity) })),
      });
      await invalidate('/transfers', '/stock', '/products', '/dashboard');
      toast.success(`${r.code} — ${t(v.receiveNow && canReceiveTo ? S.arrived : S.sentAwaiting)}`);
      nav(`/transfers?open=${r.id}`);
    } catch (e) { if (!L.applyServer(e, 'items')) applyServerError(form, e); }
  });

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader back="/transfers" title={t(S.newTransfer)} description={t(S.newTransferDesc)}
        actions={<Button type="submit" loading={form.formState.isSubmitting}><Send />{t(S.send)}</Button>} />
      <Card className="space-y-5 p-5">
        <div className="grid items-start gap-4 sm:grid-cols-[1fr_auto_1fr_12rem]">
          <SelectField form={form} name="fromWarehouseId" label={t(S.fromWarehouse)} required options={mine.options} disabled={L.lines.length > 0}
            hint={L.lines.length > 0 ? t(S.removeToChange) : undefined} />
          <ArrowRight className="mt-8 hidden size-5 text-muted-foreground sm:block" />
          <SelectField form={form} name="toWarehouseId" label={t(S.toWarehouse)} required options={all.options.filter((o) => o.value !== from)} />
          <DateField form={form} name="date" required />
        </div>
        <Field label={t(C.addProducts)}>
          <VariantPicker warehouseId={from} onPick={(h) => L.add(lineFromHit(h))} />
        </Field>
        <LinesTable lines={L.lines} onRemove={L.remove} columns={[
          { header: t(S.inWarehouseCol), align: 'right', className: 'w-28', cell: (l) => <span className={cn('inline-block pt-1.5', l.onHand <= 0 ? 'text-destructive' : 'text-muted-foreground')}>{qty(l.onHand)}</span> },
          {
            header: t(S.toSend), align: 'right', className: 'w-36',
            cell: (l) => <><NumberInput id={`qty-${l.key}`} value={l.quantity} onChange={(v) => L.update(l.key, { quantity: v })} invalid={!!L.errors[l.key]?.quantity} suffix={l.unit ?? undefined} /><LineError msg={L.errors[l.key]?.quantity} /></>,
          },
        ]} />
        <TextareaField form={form} name="note" label={t(C.note)} placeholder={t(S.transferNotePh)} rows={2} />
        {canReceiveTo && <CheckboxField form={form} name="receiveNow" label={t(S.receiveNow)} />}
      </Card>
    </form>
  );
}
