import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { post } from '@/lib/api';
import { Dialog } from '@/components/ui/overlay';
import { Button } from '@/components/ui/core';
import { TextField, applyServerError } from '@/components/form';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { AU } from '@/i18n/admin';

const schema = z.object({
  oldPassword: z.string().min(1, zm(AU.currentRequired)),
  newPassword: z.string().min(8, zm(AU.min8)),
  confirm: z.string(),
}).refine((v) => v.newPassword === v.confirm, { ...zm(AU.mismatch), path: ['confirm'] });

export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { oldPassword: '', newPassword: '', confirm: '' } });
  const submit = form.handleSubmit(async (v) => {
    try {
      await post('/auth/change-password', { oldPassword: v.oldPassword, newPassword: v.newPassword });
      toast.success(t(AU.changed));
      form.reset(); onOpenChange(false);
    } catch (e) { applyServerError(form, e); }
  });
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) form.reset(); onOpenChange(o); }} title={t(AU.title)} size="sm"
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button><Button onClick={submit} loading={form.formState.isSubmitting}>{t(AU.change)}</Button></>}>
      <form onSubmit={submit} className="space-y-4">
        <TextField form={form} name="oldPassword" label={t(AU.current)} type="password" autoComplete="current-password" required />
        <TextField form={form} name="newPassword" label={t(AU.newPassword)} type="password" autoComplete="new-password" hint={t(AU.min8)} required />
        <TextField form={form} name="confirm" label={t(AU.repeat)} type="password" autoComplete="new-password" required />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
