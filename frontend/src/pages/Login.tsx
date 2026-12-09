import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Lock, User } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { errMsg } from '@/lib/api';
import { Button, Input, Label } from '@/components/ui/core';

const schema = z.object({ username: z.string().trim().min(1, 'Username দিন'), password: z.string().min(1, 'Password দিন') });

export default function Login() {
  const { login } = useAuth();
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { username: '', password: '' } });
  const e = form.formState.errors;

  const submit = form.handleSubmit(async (v) => {
    setError('');
    try { await login(v.username, v.password); } catch (err) { setError(errMsg(err)); }
  });

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-sidebar p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-sidebar-active/10 blur-3xl" />
        <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-sidebar-active/15 text-sidebar-active">
            <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M12 21V9m0 0c0-2.5 1.8-4.5 4.5-4.5 0 2.5-1.8 4.5-4.5 4.5Zm0 4c0-2.5-1.8-4.5-4.5-4.5 0 2.5 1.8 4.5 4.5 4.5Zm0 4.5c0-2.5 1.8-4.5 4.5-4.5 0 2.5-1.8 4.5-4.5 4.5Z" /></svg>
          </span>
          <span className="text-lg font-semibold">Chashi Bari</span>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-3xl font-semibold leading-snug">পণ্য, স্টক, কেনা-বেচা — পুরো ব্যবসা এক জায়গায়।</h2>
          <p className="mt-4 text-sidebar-foreground/80">একাধিক গুদাম, supplier-এর হিসাব, staff-এর অনুমতি — সব কিছু নিজের মত করে চালান।</p>
        </div>
        <p className="relative text-sm text-sidebar-muted">© {new Date().getFullYear()} Chashi Bari</p>
      </div>

      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-6" noValidate>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">স্বাগতম 👋</h1>
            <p className="mt-1 text-sm text-muted-foreground">চালিয়ে যেতে login করুন</p>
          </div>
          {error && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">{error}</div>}
          <div className="space-y-1.5">
            <Label htmlFor="u">Username</Label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="u" autoFocus autoComplete="username" autoCapitalize="none" className="h-10 pl-9" aria-invalid={!!e.username || undefined} {...form.register('username')} />
            </div>
            {e.username && <p className="text-xs text-destructive">{e.username.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p">Password</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="p" type={show ? 'text' : 'password'} autoComplete="current-password" className="h-10 px-9" aria-invalid={!!e.password || undefined} {...form.register('password')} />
              <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label={show ? 'লুকান' : 'দেখান'}>
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {e.password && <p className="text-xs text-destructive">{e.password.message}</p>}
          </div>
          <Button type="submit" size="lg" className="w-full" loading={form.formState.isSubmitting}>Login</Button>
        </form>
      </div>
    </div>
  );
}
