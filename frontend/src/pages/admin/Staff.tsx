import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Crown, Plus, Warehouse as WarehouseIcon } from 'lucide-react';
import { get, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useInvalidate, useWarehouses } from '@/lib/queries';
import type { Role, User } from '@/lib/types';
import { cn, date } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Checkbox } from '@/components/ui/core';
import { Dialog } from '@/components/ui/overlay';
import { DataTable, FilterSelect, TableToolbar, useClientList, useListState, type Column } from '@/components/data-table';
import { Field, SwitchField, TextField, applyServerError } from '@/components/form';
import { Muted } from '@/components/common';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { AD } from '@/i18n/admin';

export default function Staff() {
  const { me } = useAuth();
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const { data, isLoading, error } = useQuery({ queryKey: ['/users'], queryFn: () => get<User[]>('/users') });
  const roles = useQuery({ queryKey: ['/roles/options'], queryFn: () => get<Role[]>('/roles/options') });
  const state = useListState({ defaultSort: 'name:asc', filterKeys: ['roleId', 'active'] });
  const filtered = useMemo(() => (data ?? []).filter((u) =>
    (!state.filters.roleId || u.roles.some((r) => String(r.id) === state.filters.roleId)) &&
    (!state.filters.active || String(u.active) === state.filters.active)), [data, state.filters.roleId, state.filters.active]);

  const columns: Column<User>[] = [
    {
      id: 'name', header: t(C.name), sortValue: (u) => u.name, fixed: true,
      cell: (u) => (
        <div className="flex items-center gap-3">
          <span className={cn('flex size-8 items-center justify-center rounded-full text-xs font-semibold', u.active ? 'bg-secondary text-primary' : 'bg-muted text-muted-foreground')}>
            {u.name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
          </span>
          <div><div className="font-medium">{u.name}{u.id === me?.id && <Muted className="ml-1.5">{t(AD.you)}</Muted>}</div><Muted>@{u.username}</Muted></div>
        </div>
      ),
    },
    { id: 'roles', header: t(AD.role), cell: (u) => <div className="flex flex-wrap gap-1">{u.roles.map((r) => <Badge key={r.id} tone={r.isOwner ? 'violet' : 'outline'}>{r.isOwner && <Crown />}{r.name}</Badge>)}</div> },
    { id: 'warehouses', header: t(C.warehouse), cell: (u) => u.warehouses.length ? <span className="text-sm">{u.warehouses.map((w) => w.name).join(', ')}</span> : <Muted>{t(C.allWarehouses)}</Muted> },
    { id: 'active', header: t(C.status), sortValue: (u) => (u.active ? 0 : 1), cell: (u) => (u.active ? <Badge tone="green">{t(C.active)}</Badge> : <Badge>{t(C.inactive)}</Badge>) },
    { id: 'createdAt', header: t(AD.added), sortValue: (u) => u.createdAt, cell: (u) => <Muted>{date(u.createdAt)}</Muted> },
  ];
  const view = useClientList(filtered, columns, state, (u) => `${u.name} ${u.username}`);

  return (
    <>
      <PageHeader title={t(AD.staffTitle)} description={t(AD.staffDesc)}
        actions={<Button onClick={() => setEditing('new')}><Plus />{t(AD.newStaff)}</Button>} />
      <DataTable columns={columns} rows={view.rows} total={view.total} state={state} loading={isLoading} error={error} getRowId={(u) => u.id}
        onRowClick={(u) => setEditing(u)} rowClassName={(u) => (u.active ? undefined : 'opacity-60')}
        toolbar={<TableToolbar state={state} searchPlaceholder={t(AD.staffSearch)} filters={<>
          <FilterSelect state={state} name="roleId" placeholder={t(AD.allRoles)} options={(roles.data ?? []).map((r) => ({ value: String(r.id), label: r.name }))} />
          <FilterSelect state={state} name="active" placeholder={t(C.activeAndInactive)} options={[{ value: 'true', label: t(C.onlyActive) }, { value: 'false', label: t(C.onlyInactive) }]} />
        </>} />} />
      <UserDialog value={editing} roles={roles.data ?? []} onClose={() => setEditing(null)} />
    </>
  );
}

const schema = z.object({
  name: z.string().trim().min(1, zm(AD.nameRequired)).max(80),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/, zm(AD.usernameRule)),
  password: z.string(),
  roleIds: z.array(z.number()).min(1, zm(AD.roleRequired)),
  warehouseIds: z.array(z.number()),
  active: z.boolean(),
});

function UserDialog({ value, roles, onClose }: { value: User | 'new' | null; roles: Role[]; onClose: () => void }) {
  const { me, refresh } = useAuth();
  const u = value && value !== 'new' ? value : null;
  const invalidate = useInvalidate();
  const wh = useWarehouses();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: '', username: '', password: '', roleIds: [] as number[], warehouseIds: [] as number[], active: true } });
  useEffect(() => {
    if (value) form.reset({ name: u?.name ?? '', username: u?.username ?? '', password: '', roleIds: u?.roles.map((r) => r.id) ?? [], warehouseIds: u?.warehouses.map((w) => w.id) ?? [], active: u?.active ?? true });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = form.handleSubmit(async (v) => {
    if (!u && v.password.length < 8) return form.setError('password', { message: t(AD.passwordMin) });
    if (u && v.password && v.password.length < 8) return form.setError('password', { message: t(AD.passwordMin) });
    try {
      const body = { ...v, password: v.password || undefined, username: u ? undefined : v.username };
      if (u) await put(`/users/${u.id}`, body); else await post('/users', body);
      await invalidate('/users', '/roles');
      if (u?.id === me?.id) await refresh();
      toast.success(t(u ? AD.updated : AD.staffAdded(v.name)));
      onClose();
    } catch (e) { applyServerError(form, e); }
  });
  const err = form.formState.errors;

  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()} title={u ? u.name : t(AD.newStaff)} description={u ? `@${u.username}` : t(AD.newStaffDesc)} size="lg"
      footer={<><Button variant="outline" onClick={onClose}>{t(C.cancel)}</Button><Button onClick={submit} loading={form.formState.isSubmitting}>{t(C.save)}</Button></>}>
      <form onSubmit={submit} className="space-y-5" noValidate autoComplete="off">
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField form={form} name="name" label={t(C.name)} required autoFocus />
          <TextField form={form} name="username" label={t(AD.username)} required disabled={!!u} inputClassName="lowercase" autoComplete="off" />
          <TextField form={form} name="password" label={t(u ? AD.newPassword : AD.password)} type="password" required={!u} autoComplete="new-password" hint={t(u ? AD.keepBlank : AD.min8)} />
        </div>

        <Field label={t(AD.role)} required error={err.roleIds?.message} hint={t(AD.rolesHint)}>
          <Controller control={form.control} name="roleIds" render={({ field }) => (
            <div className="grid gap-2 sm:grid-cols-2">
              {roles.map((r) => {
                const locked = r.isOwner && !me?.isOwner;
                const on = field.value.includes(r.id);
                return (
                  <label key={r.id} className={cn('flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors', on && 'border-primary/50 bg-primary/5', locked && 'cursor-not-allowed opacity-50')}>
                    <Checkbox checked={on} disabled={locked} className="mt-0.5" onCheckedChange={(c) => field.onChange(c ? [...field.value, r.id] : field.value.filter((x) => x !== r.id))} />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-sm font-medium">{r.isOwner && <Crown className="size-3.5 text-violet-600" />}{r.name}</span>
                      {r.description && <span className="mt-0.5 block text-xs text-muted-foreground">{r.description}</span>}
                    </span>
                  </label>
                );
              })}
            </div>
          )} />
        </Field>

        <Field label={t(AD.warehousesLabel)} hint={t(AD.warehousesHint)}>
          <Controller control={form.control} name="warehouseIds" render={({ field }) => (
            <div className="flex flex-wrap gap-2">
              {wh.list.map((w) => {
                const on = field.value.includes(w.id);
                return (
                  <button key={w.id} type="button" onClick={() => field.onChange(on ? field.value.filter((x) => x !== w.id) : [...field.value, w.id])}
                    className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted')}>
                    <WarehouseIcon className="size-3.5" />{w.name}
                  </button>
                );
              })}
            </div>
          )} />
        </Field>

        {u && <SwitchField form={form} name="active" label={t(C.isActive)} hint={t(AD.activeHint)} disabled={u.id === me?.id} />}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
