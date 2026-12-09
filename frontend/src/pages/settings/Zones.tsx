import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Calculator, MapPinned, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { apiError, del, post, put } from '@/lib/api';
import { useInvalidate, useZones, zoneCharge } from '@/lib/queries';
import type { DeliveryZone } from '@/lib/types';
import { cn, money, qty } from '@/lib/utils';
import { Badge, Button, Card, CardHeader, Skeleton } from '@/components/ui/core';
import { Dialog, useConfirm } from '@/components/ui/overlay';
import { MoneyField, NumberField, SwitchField, TextField, applyServerError } from '@/components/form';
import { EmptyState } from '@/components/data-table';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { F } from '@/i18n/finance';
import { ST } from '@/i18n/admin';

const kg = (g: number) => qty(g / 1000);

export default function ZonesSettings() {
  const { list, isLoading } = useZones({ includeInactive: true });
  const [editing, setEditing] = useState<DeliveryZone | 'new' | null>(null);
  const confirm = useConfirm();
  const invalidate = useInvalidate();
  const sorted = [...list].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);

  const remove = async (z: DeliveryZone) => {
    if (!(await confirm({ title: t(F.deleteZoneTitle(z.name)), description: t(F.deleteZoneDesc), tone: 'danger', confirmText: t(C.delete) }))) return;
    try { await del(`/delivery-zones/${z.id}`); await invalidate('/delivery-zones'); toast.success(t(F.zoneDeleted)); }
    catch (e) {
      const err = apiError(e);
      if (err.status === 409 && z.active) {
        if (await confirm({ title: t(F.zoneInUse), description: err.message, confirmText: t(F.deactivate) })) {
          try { await put(`/delivery-zones/${z.id}`, { ...z, active: false }); await invalidate('/delivery-zones'); toast.success(t(F.zoneUpdated)); } catch (x) { toast.error(apiError(x).message); }
        }
      } else toast.error(err.message);
    }
  };

  return (
    <Card>
      <CardHeader title={t(F.zonesTitle)} description={t(F.zonesDesc)} actions={<Button size="sm" onClick={() => setEditing('new')}><Plus />{t(F.newZone)}</Button>} />
      {isLoading ? <div className="p-5"><Skeleton className="h-32" /></div> : !sorted.length ? (
        <div className="py-12"><EmptyState icon={<MapPinned className="size-5" />} title={t(F.noZones)} description={t(F.noZonesHint)} action={<Button size="sm" onClick={() => setEditing('new')}><Plus />{t(F.newZone)}</Button>} /></div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-[13px] text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium">
                <th className="text-left">{t(F.zoneName)}</th><th className="text-right">{t(F.charge)}</th><th className="text-right">{t(F.baseWeight)}</th><th className="text-right">{t(F.extraPerKg)}</th><th className="text-left">{t(F.example)}</th><th />
              </tr>
            </thead>
            <tbody>
              {sorted.map((z) => (
                <tr key={z.id} className={cn('border-t', !z.active && 'bg-muted/30 text-muted-foreground')}>
                  <td className="px-4 py-3"><div className="flex flex-wrap items-center gap-2 font-medium">{z.name}{z.isDefault && <Badge tone="green"><Star />{t(C.main)}</Badge>}{!z.active && <Badge>{t(C.inactive)}</Badge>}</div></td>
                  <td className="num px-4 py-3 text-right font-medium">{money(z.charge)}</td>
                  <td className="num px-4 py-3 text-right">{t(F.upToX(kg(z.baseWeightGrams)))}</td>
                  <td className="num px-4 py-3 text-right">{money(z.extraPerKg)}</td>
                  <td className="num whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">{t(F.exampleX('2.5', money(zoneCharge(z, 2500))))}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <Button variant="ghost" size="icon-sm" onClick={() => setEditing(z)} aria-label={t(C.edit)}><Pencil /></Button>
                    <Button variant="ghost" size="icon-sm" onClick={() => remove(z)} aria-label={t(C.delete)} disabled={z.isDefault}><Trash2 className="text-muted-foreground" /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ZoneDialog value={editing} onClose={() => setEditing(null)} nextOrder={(sorted.at(-1)?.sortOrder ?? 0) + 1} />
    </Card>
  );
}

const money0 = z.string().refine((v) => v !== '' && Number(v) >= 0, zm(F.amountRequired));
const schema = z.object({ name: z.string().trim().min(1, zm(F.zoneNameRequired)).max(80), charge: money0, baseWeightKg: money0, extraPerKg: money0, isDefault: z.boolean(), active: z.boolean() });

function ZoneDialog({ value, onClose, nextOrder }: { value: DeliveryZone | 'new' | null; onClose: () => void; nextOrder: number }) {
  const zn = value && value !== 'new' ? value : null;
  const invalidate = useInvalidate();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: '', charge: '', baseWeightKg: '1', extraPerKg: '', isDefault: false, active: true } });
  useEffect(() => {
    if (value) form.reset({ name: zn?.name ?? '', charge: zn ? String(zn.charge) : '', baseWeightKg: zn ? String(zn.baseWeightGrams / 1000) : '1', extraPerKg: zn ? String(zn.extraPerKg) : '0', isDefault: zn?.isDefault ?? false, active: zn?.active ?? true });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = form.watch();
  const preview: DeliveryZone = { id: 0, name: '', sortOrder: 0, active: true, isDefault: false, charge: Number(v.charge) || 0, baseWeightGrams: Math.round((Number(v.baseWeightKg) || 0) * 1000), extraPerKg: Number(v.extraPerKg) || 0 };

  const submit = form.handleSubmit(async (x) => {
    const body = { name: x.name, charge: Number(x.charge), baseWeightGrams: Math.round(Number(x.baseWeightKg) * 1000), extraPerKg: Number(x.extraPerKg), isDefault: x.isDefault, active: x.active };
    try {
      if (zn) await put(`/delivery-zones/${zn.id}`, { ...body, sortOrder: zn.sortOrder }); else await post('/delivery-zones', { ...body, sortOrder: nextOrder });
      await invalidate('/delivery-zones');
      toast.success(t(zn ? F.zoneUpdated : F.zoneAdded));
      onClose();
    } catch (e) { applyServerError(form, e); }
  });

  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()} title={zn ? t(ST.editX(zn.name)) : t(F.newZone)}
      footer={<><Button variant="outline" onClick={onClose}>{t(C.cancel)}</Button><Button onClick={submit} loading={form.formState.isSubmitting}>{t(C.save)}</Button></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextField form={form} name="name" label={t(F.zoneName)} required autoFocus placeholder={t(F.zoneNamePh)} />
        <div className="grid gap-4 sm:grid-cols-3">
          <MoneyField form={form} name="charge" label={t(F.charge)} required />
          <NumberField form={form} name="baseWeightKg" label={t(F.baseWeight)} suffix="kg" required />
          <MoneyField form={form} name="extraPerKg" label={t(F.extraPerKg)} required />
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">{t(F.baseWeightHint)}</p>
        <div className="rounded-lg border bg-muted/40 p-3">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium"><Calculator className="size-4 text-muted-foreground" />{t(F.example)}</div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
            {[0.5, 1, 2.5, 5].map((w) => (
              <div key={w} className="num flex justify-between gap-2 rounded-md bg-card px-2 py-1"><span className="text-muted-foreground">{w} kg</span><span className="font-medium">{money(zoneCharge(preview, w * 1000))}</span></div>
            ))}
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <SwitchField form={form} name="isDefault" label={t(F.defaultZone)} hint={t(F.defaultZoneHint)} disabled={zn?.isDefault} />
          {zn && <SwitchField form={form} name="active" label={t(C.isActive)} disabled={zn.isDefault} />}
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
