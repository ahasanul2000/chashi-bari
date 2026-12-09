import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useFieldArray, useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Copy, GripVertical, Plus, Save, Trash2, Warehouse } from 'lucide-react';
import { del, get, post, put, type Page } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useInvalidate, useLookups } from '@/lib/queries';
import type { Product, Supplier } from '@/lib/types';
import { cn, money, qty } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, Input, Skeleton, Switch, Tip } from '@/components/ui/core';
import { useConfirm } from '@/components/ui/overlay';
import { ComboField, FormSection, NumberInput, SelectField, SwitchField, TextField, TextareaField, applyServerError } from '@/components/form';
import { Muted } from '@/components/common';
import { t, zm, type Msg } from '@/i18n';
import { C } from '@/i18n/common';
import { P } from '@/i18n/stock';

const num = (label: Msg, opt = false) => z.string().trim().refine((v) => (opt && v === '') || (v !== '' && !isNaN(Number(v)) && Number(v) >= 0), { error: () => t(opt ? P.validNumberX(t(label)) : P.enterX(t(label))) });

const variantSchema = z.object({
  id: z.number().optional(),
  name: z.string().trim().max(80),
  sku: z.string().trim().max(40),
  barcode: z.string().trim().max(64),
  sellPrice: num(P.sellPrice),
  wholesalePrice: num(P.wholesalePrice, true),
  weightGrams: z.string().trim().refine((v) => v === '' || /^\d+$/.test(v), zm(P.gramsWhole)),
  minStock: num(P.minimum, true),
  active: z.boolean(),
});
const schema = z.object({
  name: z.string().trim().min(1, zm(P.nameRequired)).max(150),
  code: z.string().trim().max(20),
  categoryId: z.string(),
  unitId: z.string(),
  supplierId: z.string(),
  description: z.string().max(5000),
  notes: z.string().max(2000),
  active: z.boolean(),
  variants: z.array(variantSchema).min(1, zm(P.needOneSize)),
}).superRefine((v, ctx) => {
  if (v.variants.length > 1) v.variants.forEach((x, i) => { if (!x.name) ctx.addIssue({ code: 'custom', path: ['variants', i, 'name'], message: t(P.sizeNameRequired) }); });
  const seen = new Map<string, number>();
  v.variants.forEach((x, i) => {
    const k = x.name.toLowerCase();
    if (seen.has(k)) ctx.addIssue({ code: 'custom', path: ['variants', i, 'name'], message: t(P.duplicateName) });
    seen.set(k, i);
  });
});
type FormIn = z.input<typeof schema>;
type VariantIn = FormIn['variants'][number];

const emptyVariant = (): VariantIn => ({ name: '', sku: '', barcode: '', sellPrice: '', wholesalePrice: '', weightGrams: '', minStock: '', active: true });
const s = (v: unknown) => (v == null ? '' : String(v));

export default function ProductEdit() {
  const { id } = useParams();
  const isNew = !id;
  const nav = useNavigate();
  const { can } = useAuth();
  const confirm = useConfirm();
  const invalidate = useInvalidate();
  const readOnly = !isNew && !can('products.edit');
  const showCost = can('products.cost');

  const { data: product, isLoading } = useQuery({ queryKey: ['/products', id], queryFn: () => get<Product>(`/products/${id}`), enabled: !isNew });
  const categories = useLookups('category');
  const units = useLookups('unit');
  const suppliers = useQuery({ queryKey: ['/suppliers', 'options'], queryFn: () => get<Page<Supplier>>('/suppliers', { pageSize: 500, active: 'true', sort: 'name:asc' }), enabled: can('suppliers.view') });

  const form = useForm<FormIn>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', code: '', categoryId: '', unitId: '', supplierId: '', description: '', notes: '', active: true, variants: [emptyVariant()] },
  });
  const variants = useFieldArray({ control: form.control, name: 'variants' });

  useEffect(() => {
    if (!product) return;
    form.reset({
      name: product.name, code: product.code, categoryId: s(product.category?.id), unitId: s(product.unit?.id), supplierId: s(product.supplier?.id),
      description: s(product.description), notes: s(product.notes), active: product.active,
      variants: product.variants.map((v) => ({
        id: v.id, name: v.name, sku: v.sku, barcode: s(v.barcode), sellPrice: s(v.sellPrice), wholesalePrice: s(v.wholesalePrice),
        weightGrams: s(v.weightGrams), minStock: v.minStock ? s(v.minStock) : '', active: v.active,
      })),
    });
  }, [product, form]);

  const submit = form.handleSubmit(async (v) => {
    const body = {
      ...v, code: v.code || null, categoryId: v.categoryId || null, unitId: v.unitId || null, supplierId: v.supplierId || null,
      variants: v.variants.map((x) => ({ ...x, sku: x.sku || null, barcode: x.barcode || null, wholesalePrice: x.wholesalePrice || null, weightGrams: x.weightGrams || null, minStock: x.minStock || 0 })),
    };
    try {
      const saved = isNew ? await post<Product>('/products', body) : await put<Product>(`/products/${id}`, body);
      await invalidate('/products', '/stock', '/dashboard');
      toast.success(isNew ? t(P.created(saved.code)) : t(P.saved));
      if (isNew) nav(`/products/${saved.id}`, { replace: true }); else form.reset(form.getValues());
    } catch (e) { applyServerError(form, e); }
  });

  const remove = async () => {
    const ok = await confirm({ title: t(P.deleteTitle), description: t(P.deleteDesc), tone: 'danger', confirmText: t(C.delete) });
    if (!ok) return;
    try { await del(`/products/${id}`); await invalidate('/products', '/dashboard'); toast.success(t(P.deleted)); nav('/products'); }
    catch (e) { applyServerError(form, e); }
  };

  const removeVariant = async (i: number) => {
    const v = form.getValues(`variants.${i}`);
    const live = product?.variants.find((x) => x.id === v.id);
    if (live && (live.onHand !== 0)) {
      const ok = await confirm({ title: t(P.sizeHasStockTitle), description: t(P.sizeHasStockDesc(qty(live.onHand))), confirmText: t(P.removeAnyway), tone: 'danger' });
      if (!ok) return;
    }
    variants.remove(i);
  };

  if (!isNew && isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-96 w-full" /></div>;
  const err = form.formState.errors;
  const live = (vid?: number) => product?.variants.find((x) => x.id === vid);

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader back="/products" title={isNew ? t(P.newProduct) : product?.name ?? ''}
        badge={!isNew && product && <>{!product.active && <Badge>{t(C.inactive)}</Badge>}<Badge tone="outline" className="num">{product.code}</Badge></>}
        actions={!readOnly && <>
          {!isNew && can('products.delete') && <Button type="button" variant="ghost" className="text-destructive" onClick={remove}><Trash2 />{t(C.delete)}</Button>}
          <Button type="submit" loading={form.formState.isSubmitting} disabled={!isNew && !form.formState.isDirty}><Save />{t(C.save)}</Button>
        </>} />

      <fieldset disabled={readOnly} className="space-y-6">
        <Card className="px-6 py-2">
          <FormSection title={t(P.basicInfo)} description={t(P.basicInfoDesc)}>
            <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
              <TextField form={form} name="name" label={t(P.productName)} required placeholder={t(P.productNamePh)} autoFocus={isNew} />
              <TextField form={form} name="code" label={t(C.code)} placeholder={t(P.codeAuto)} inputClassName="uppercase num" />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <ComboField form={form} name="categoryId" label={t(C.category)} options={categories.options} placeholder={t(C.select)} clearable />
              <SelectField form={form} name="unitId" label={t(P.unit)} options={units.options} placeholder={t(C.select)} clearable />
              {can('suppliers.view') && (
                <ComboField form={form} name="supplierId" label={t(P.mainSupplier)} clearable placeholder={t(C.select)}
                  options={(suppliers.data?.rows ?? []).map((x) => ({ value: String(x.id), label: x.name, hint: x.code }))} />
              )}
            </div>
            <TextareaField form={form} name="description" label={t(P.descriptionLabel)} placeholder={t(P.descriptionPh)} />
          </FormSection>

          <FormSection stacked title={t(P.variantsTitle)} description={t(P.variantsDesc)}>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[56rem] text-sm">
                <thead className="bg-muted/60 text-[13px] text-muted-foreground">
                  <tr className="[&>th]:px-2 [&>th]:py-2 [&>th]:text-left [&>th]:font-medium">
                    <th className="w-6" /><th className="min-w-48">{t(P.sizeName)}</th><th className="w-32">SKU</th><th className="w-36">Barcode</th>
                    <th className="w-28 !text-right">{t(P.sellPriceReq)}</th><th className="w-28 !text-right">Wholesale</th>
                    <th className="w-24 !text-right">{t(P.weightG)}</th><th className="w-24 !text-right">{t(P.minimum)}</th><th className="w-14 text-center">{t(C.active)}</th><th className="w-10" />
                  </tr>
                </thead>
                <tbody>
                  {variants.fields.map((f, i) => {
                    const ve = err.variants?.[i];
                    const lv = live(form.getValues(`variants.${i}.id`));
                    return (
                      <tr key={f.id} className="border-t align-top [&>td]:px-2 [&>td]:py-2">
                        <td className="pt-4 text-muted-foreground"><GripVertical className="size-4 opacity-40" /></td>
                        <td>
                          <Input {...form.register(`variants.${i}.name`)} placeholder={t(variants.fields.length > 1 ? P.sizeNamePhMany : P.sizeNamePhOne)} aria-invalid={!!ve?.name || undefined} />
                          {ve?.name && <p className="mt-1 text-xs text-destructive">{ve.name.message}</p>}
                          {lv && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                              <Tip content={lv.warehouses.length ? lv.warehouses.map((w) => `${w.name}: ${qty(w.onHand)}`).join(' · ') : t(P.inNoWarehouse)}>
                                <span className="inline-flex items-center gap-1"><Warehouse className="size-3" />{t(P.stockLabel)} <b className={cn('num', lv.onHand <= 0 && 'text-destructive')}>{qty(lv.onHand)}</b></span>
                              </Tip>
                              {showCost && <span>{t(P.avgCost)} <b className="num">{money(lv.avgCost)}</b></span>}
                              {showCost && lv.margin != null && (lv.avgCost ?? 0) > 0 && <span>{t(P.profit)} <b className={cn('num', lv.margin < 0 ? 'text-destructive' : 'text-emerald-600')}>{Math.round(lv.margin * 100)}%</b></span>}
                            </div>
                          )}
                        </td>
                        <td><Input {...form.register(`variants.${i}.sku`)} placeholder={t(P.auto)} className="num uppercase" aria-invalid={!!ve?.sku || undefined} />{ve?.sku && <p className="mt-1 text-xs text-destructive">{ve.sku.message}</p>}</td>
                        <td><Input {...form.register(`variants.${i}.barcode`)} placeholder={t(P.scanPh)} className="num" aria-invalid={!!ve?.barcode || undefined} />{ve?.barcode && <p className="mt-1 text-xs text-destructive">{ve.barcode.message}</p>}</td>
                        {(['sellPrice', 'wholesalePrice', 'weightGrams', 'minStock'] as const).map((k) => (
                          <td key={k}>
                            <Controller control={form.control} name={`variants.${i}.${k}`} render={({ field }) => (
                              <NumberInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} invalid={!!ve?.[k]} placeholder={k === 'sellPrice' ? '0' : '—'} />
                            )} />
                            {ve?.[k] && <p className="mt-1 text-xs text-destructive">{ve[k]?.message}</p>}
                          </td>
                        ))}
                        <td className="pt-4 text-center">
                          <Controller control={form.control} name={`variants.${i}.active`} render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} aria-label={t(C.active)} />} />
                        </td>
                        <td className="pt-2.5">
                          {variants.fields.length > 1 && !readOnly && (
                            <Button type="button" variant="ghost" size="icon-sm" onClick={() => removeVariant(i)} aria-label={t(C.remove)}><Trash2 className="text-muted-foreground" /></Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {err.variants?.root && <p className="text-xs text-destructive">{err.variants.root.message}</p>}
            {!readOnly && (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => variants.append(emptyVariant())}><Plus />{t(P.addSize)}</Button>
                {variants.fields.length > 0 && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => {
                    const last = form.getValues(`variants.${variants.fields.length - 1}`);
                    variants.append({ ...last, id: undefined, name: '', sku: '', barcode: '' });
                  }}><Copy />{t(P.copyLast)}</Button>
                )}
              </div>
            )}
            <Muted>{t(P.minimumHint)}</Muted>
          </FormSection>

          <FormSection title={t(P.other)}>
            <TextareaField form={form} name="notes" label={t(P.internalNote)} placeholder={t(P.internalNotePh)} rows={2} />
            <SwitchField form={form} name="active" label={t(P.productActive)} hint={t(P.productActiveHint)} />
          </FormSection>
        </Card>
      </fieldset>
    </form>
  );
}
