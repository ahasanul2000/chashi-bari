import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Save } from 'lucide-react';
import { put } from '@/lib/api';
import { useInvalidate, useOrderSettings } from '@/lib/queries';
import { Button, Card, CardHeader, Skeleton } from '@/components/ui/core';
import { MoneyField, NumberField, SwitchField, applyServerError } from '@/components/form';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { F } from '@/i18n/finance';

const int = (a: number, b: number) => z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= a && Number(v) <= b, zm(F.between(a, b)));
const schema = z.object({ codAlertDays: int(1, 90), riskReturns: int(1, 20), defaultPackagingCost: z.string(), requireAdvanceForRisky: z.boolean() });

/** অর্ডারের নিয়ম: COD সতর্কতা, ঝুঁকিপূর্ণ ক্রেতা, প্যাকেজিং */
export function OrderRulesCard() {
  const { data, isLoading } = useOrderSettings();
  const invalidate = useInvalidate();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { codAlertDays: '7', riskReturns: '2', defaultPackagingCost: '0', requireAdvanceForRisky: false } });
  useEffect(() => {
    if (data) form.reset({ codAlertDays: String(data.codAlertDays), riskReturns: String(data.riskReturns), defaultPackagingCost: String(data.defaultPackagingCost ?? 0), requireAdvanceForRisky: !!data.requireAdvanceForRisky });
  }, [data, form]);
  const submit = form.handleSubmit(async (v) => {
    const body = { codAlertDays: Number(v.codAlertDays), riskReturns: Number(v.riskReturns), defaultPackagingCost: Number(v.defaultPackagingCost) || 0, requireAdvanceForRisky: v.requireAdvanceForRisky };
    try { await put('/settings/orders', body); await invalidate('/settings', '/cod', '/customers'); toast.success(t(F.rulesSaved)); form.reset(v); }
    catch (e) { applyServerError(form, e); }
  });
  if (isLoading) return <Skeleton className="h-64" />;
  return (
    <Card>
      <CardHeader title={t(F.orderRules)} description={t(F.orderRulesDesc)}
        actions={<Button size="sm" onClick={submit} loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}><Save />{t(C.save)}</Button>} />
      <form onSubmit={submit} className="grid gap-4 p-5 sm:grid-cols-3" noValidate>
        <NumberField form={form} name="codAlertDays" label={t(F.codAlertDays)} hint={t(F.codAlertDaysHint)} suffix={t(F.daysUnit)} />
        <NumberField form={form} name="riskReturns" label={t(F.riskReturns)} hint={t(F.riskReturnsHint)} />
        <MoneyField form={form} name="defaultPackagingCost" label={t(F.defaultPackaging)} hint={t(F.defaultPackagingHint)} />
        <SwitchField form={form} name="requireAdvanceForRisky" label={t(F.requireAdvance)} hint={t(F.requireAdvanceHint)} className="sm:col-span-3" />
        <button type="submit" hidden />
      </form>
    </Card>
  );
}
