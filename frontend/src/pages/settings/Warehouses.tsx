import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { MapPin, Pencil, Plus, Star } from 'lucide-react';
import { post, put } from '@/lib/api';
import { useInvalidate, useWarehouses } from '@/lib/queries';
import type { Warehouse } from '@/lib/types';
import { Badge, Button, Card, CardHeader, Skeleton } from '@/components/ui/core';
import { Dialog } from '@/components/ui/overlay';
import { SwitchField, TextField, TextareaField, applyServerError } from '@/components/form';
import { Code } from '@/components/common';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { ST } from '@/i18n/admin';

export default function WarehousesSettings() {
  const { list, isLoading } = useWarehouses({ includeInactive: true });
  const [editing, setEditing] = useState<Warehouse | 'new' | null>(null);
  return (
    <Card>
      <CardHeader title={t(ST.warehouses)} description={t(ST.warehousesDesc)}
        actions={<Button size="sm" onClick={() => setEditing('new')}><Plus />{t(ST.newWarehouse)}</Button>} />
      <div className="divide-y">
        {isLoading && <div className="p-5"><Skeleton className="h-24" /></div>}
        {list.map((w) => (
          <div key={w.id} className="flex items-center gap-4 px-5 py-3.5">
            <Code>{w.code}</Code>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-medium">{w.name}{w.isDefault && <Badge tone="green"><Star />{t(C.main)}</Badge>}{!w.active && <Badge>{t(C.inactive)}</Badge>}</div>
              {w.address && <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="size-3" />{w.address}</div>}
            </div>
            <Button variant="ghost" size="icon-sm" onClick={() => setEditing(w)} aria-label={t(C.edit)}><Pencil /></Button>
          </div>
        ))}
      </div>
      <WarehouseDialog value={editing} onClose={() => setEditing(null)} />
    </Card>
  );
}

const schema = z.object({ name: z.string().trim().min(1, zm(ST.warehouseNameRequired)).max(80), address: z.string().max(500), isDefault: z.boolean(), active: z.boolean() });

function WarehouseDialog({ value, onClose }: { value: Warehouse | 'new' | null; onClose: () => void }) {
  const w = value && value !== 'new' ? value : null;
  const invalidate = useInvalidate();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: '', address: '', isDefault: false, active: true } });
  useEffect(() => { if (value) form.reset({ name: w?.name ?? '', address: w?.address ?? '', isDefault: w?.isDefault ?? false, active: w?.active ?? true }); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = form.handleSubmit(async (v) => {
    try {
      if (w) await put(`/warehouses/${w.id}`, v); else await post('/warehouses', { name: v.name, address: v.address, isDefault: v.isDefault });
      await invalidate('/warehouses');
      toast.success(t(w ? ST.updated : ST.warehouseAdded));
      onClose();
    } catch (e) { applyServerError(form, e); }
  });
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()} title={t(w ? ST.editX(w.name) : ST.newWarehouse)}
      footer={<><Button variant="outline" onClick={onClose}>{t(C.cancel)}</Button><Button onClick={submit} loading={form.formState.isSubmitting}>{t(C.save)}</Button></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextField form={form} name="name" label={t(C.name)} required autoFocus placeholder={t(ST.warehousePlaceholder)} />
        <TextareaField form={form} name="address" label={t(C.address)} rows={2} />
        <SwitchField form={form} name="isDefault" label={t(ST.defaultWarehouse)} hint={t(ST.defaultWarehouseHint)} disabled={w?.isDefault} />
        {w && <SwitchField form={form} name="active" label={t(C.isActive)} hint={t(ST.activeWarehouseHint)} disabled={w.isDefault} />}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
