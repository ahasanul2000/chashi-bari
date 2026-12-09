import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { post } from '@/lib/api';
import { Dialog } from '@/components/ui/overlay';
import { Button } from '@/components/ui/core';
import { TextField, applyServerError } from '@/components/form';

const schema = z.object({
  oldPassword: z.string().min(1, 'এখনকার password দিন'),
  newPassword: z.string().min(8, 'কমপক্ষে ৮ অক্ষর'),
  confirm: z.string(),
}).refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'দুইটা password মিলছে না' });

export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { oldPassword: '', newPassword: '', confirm: '' } });
  const submit = form.handleSubmit(async (v) => {
    try {
      await post('/auth/change-password', { oldPassword: v.oldPassword, newPassword: v.newPassword });
      toast.success('Password বদলানো হয়েছে');
      form.reset(); onOpenChange(false);
    } catch (e) { applyServerError(form, e); }
  });
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) form.reset(); onOpenChange(o); }} title="Password বদলান" size="sm"
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>বাতিল</Button><Button onClick={submit} loading={form.formState.isSubmitting}>বদলান</Button></>}>
      <form onSubmit={submit} className="space-y-4">
        <TextField form={form} name="oldPassword" label="এখনকার password" type="password" autoComplete="current-password" required />
        <TextField form={form} name="newPassword" label="নতুন password" type="password" autoComplete="new-password" hint="কমপক্ষে ৮ অক্ষর" required />
        <TextField form={form} name="confirm" label="নতুন password আবার" type="password" autoComplete="new-password" required />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
