import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, Crown, Eye, Lock, Plus, Save, Trash2, Users } from 'lucide-react';
import { del, errMsg, get, post, put } from '@/lib/api';
import { useInvalidate, usePermissionGroups } from '@/lib/queries';
import type { PermGroup, Role } from '@/lib/types';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, Checkbox, Input, Label, Skeleton, Textarea, Tip } from '@/components/ui/core';
import { useConfirm } from '@/components/ui/overlay';

export default function Roles() {
  const roles = useQuery({ queryKey: ['/roles'], queryFn: () => get<Role[]>('/roles') });
  const groups = usePermissionGroups();
  const [selected, setSelected] = useState<number | 'new' | null>(null);
  useEffect(() => { if (selected == null && roles.data?.length) setSelected(roles.data.find((r) => !r.isOwner)?.id ?? roles.data[0].id); }, [roles.data, selected]);
  const role = selected === 'new' ? null : roles.data?.find((r) => r.id === selected);

  return (
    <>
      <PageHeader title="Role ও অনুমতি" description="নিজের মত role বানান — কে কী দেখবে আর কী করতে পারবে"
        actions={<Button onClick={() => setSelected('new')}><Plus />নতুন role</Button>} />
      <div className="grid gap-6 lg:grid-cols-[17rem_1fr]">
        <Card className="h-fit p-1.5">
          {roles.isLoading && <Skeleton className="h-48" />}
          {roles.data?.map((r) => (
            <button key={r.id} type="button" onClick={() => setSelected(r.id)}
              className={cn('flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors', r.id === selected ? 'bg-secondary' : 'hover:bg-muted')}>
              <span className={cn('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md', r.isOwner ? 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300' : 'bg-muted text-muted-foreground')}>
                {r.isOwner ? <Crown className="size-3.5" /> : <Lock className="size-3.5" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{r.name}</span>
                <span className="flex gap-3 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1"><Users className="size-3" />{r.userCount ?? 0}</span>
                  <span>{r.isOwner ? 'সব অনুমতি' : `${r.permissions.length}টা অনুমতি`}</span>
                </span>
              </span>
            </button>
          ))}
          {selected === 'new' && <div className="flex items-center gap-3 rounded-lg bg-secondary px-3 py-2.5 text-sm font-medium"><Plus className="size-4" />নতুন role</div>}
        </Card>
        {groups.data && (selected === 'new' || role) && (
          <RoleEditor key={selected} role={role ?? null} groups={groups.data} onSaved={(id) => setSelected(id)} onDeleted={() => setSelected(null)} />
        )}
      </div>
    </>
  );
}

function RoleEditor({ role, groups, onSaved, onDeleted }: { role: Role | null; groups: PermGroup[]; onSaved: (id: number) => void; onDeleted: () => void }) {
  const invalidate = useInvalidate();
  const confirm = useConfirm();
  const [name, setName] = useState(role?.name ?? '');
  const [desc, setDesc] = useState(role?.description ?? '');
  const [perms, setPerms] = useState<Set<string>>(new Set(role?.permissions ?? ['dashboard.view']));
  const [busy, setBusy] = useState(false);
  const [nameErr, setNameErr] = useState('');
  const owner = !!role?.isOwner;
  const dirty = !role || name !== role.name || desc !== (role.description ?? '') || perms.size !== role.permissions.length || role.permissions.some((p) => !perms.has(p));

  const toggle = (k: string, on: boolean) => setPerms((s) => {
    const n = new Set(s);
    if (on) {
      n.add(k);
      // কিছু করতে পারলে দেখতেও পারতে হবে
      const view = k.replace(/\.\w+$/, '.view');
      if (view !== k && groups.some((g) => g.items.some((i) => i.key === view))) n.add(view);
    } else {
      n.delete(k);
      if (k.endsWith('.view')) { const mod = k.slice(0, -5); for (const x of [...n]) if (x.startsWith(mod + '.')) n.delete(x); }
    }
    return n;
  });
  const toggleGroup = (g: PermGroup, on: boolean) => setPerms((s) => { const n = new Set(s); g.items.forEach((i) => (on ? n.add(i.key) : n.delete(i.key))); return n; });

  const save = async () => {
    if (!name.trim()) return setNameErr('Role-এর নাম দিন');
    setBusy(true);
    try {
      const body = { name: name.trim(), description: desc || null, permissions: [...perms] };
      const r = role ? await put<Role>(`/roles/${role.id}`, body) : await post<Role>('/roles', body);
      await invalidate('/roles', '/users');
      toast.success(role ? 'Role হালনাগাদ হয়েছে — staff পরের কাজ থেকেই নতুন অনুমতি পাবে' : 'Role তৈরি হয়েছে');
      onSaved(r.id);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const copy = async () => {
    try { const r = await post<Role>(`/roles/${role!.id}/copy`); await invalidate('/roles'); toast.success(`"${r.name}" তৈরি হয়েছে`); onSaved(r.id); } catch (e) { toast.error(errMsg(e)); }
  };
  const remove = async () => {
    if (!(await confirm({ title: `"${role!.name}" মুছবেন?`, description: 'কোনো staff এই role-এ থাকলে মোছা যাবে না।', tone: 'danger', confirmText: 'মুছুন' }))) return;
    try { await del(`/roles/${role!.id}`); await invalidate('/roles'); toast.success('মুছে ফেলা হয়েছে'); onDeleted(); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4 border-b p-5">
        <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-[16rem_1fr]">
          <div className="space-y-1.5">
            <Label htmlFor="rn">Role-এর নাম <span className="text-destructive">*</span></Label>
            <Input id="rn" value={name} onChange={(e) => { setName(e.target.value); setNameErr(''); }} disabled={owner} aria-invalid={!!nameErr || undefined} placeholder="যেমন: দোকানের বিক্রেতা" />
            {nameErr && <p className="text-xs text-destructive">{nameErr}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rd">বিবরণ</Label>
            <Textarea id="rd" value={desc} onChange={(e) => setDesc(e.target.value)} disabled={owner} rows={1} className="min-h-9" placeholder="এই role কার জন্য" />
          </div>
        </div>
        <div className="flex gap-2 pt-6">
          {role && !owner && <Tip content="মুছুন"><Button variant="ghost" size="icon" onClick={remove} aria-label="মুছুন"><Trash2 className="text-destructive" /></Button></Tip>}
          {role && <Button variant="outline" onClick={copy}><Copy />কপি</Button>}
          {!owner && <Button onClick={save} loading={busy} disabled={!dirty}><Save />সংরক্ষণ</Button>}
        </div>
      </div>

      {owner ? (
        <div className="flex items-center gap-3 p-5 text-sm text-muted-foreground"><Crown className="size-5 text-violet-600" />Owner সব কিছু করতে পারে — এর অনুমতি বদলানো যায় না। কাছাকাছি role লাগলে "কপি" করে বদলান।</div>
      ) : (
        <div className="divide-y">
          {groups.map((g) => {
            const on = g.items.filter((i) => perms.has(i.key)).length;
            return (
              <div key={g.key} className="grid gap-3 px-5 py-4 md:grid-cols-[13rem_1fr]">
                <label className="flex cursor-pointer items-center gap-2.5 self-start">
                  <Checkbox checked={on === g.items.length ? true : on ? 'indeterminate' : false} onCheckedChange={(c) => toggleGroup(g, c === true)} />
                  <span className="text-sm font-semibold">{g.label}</span>
                  {on > 0 && <span className="text-xs text-muted-foreground">{on}/{g.items.length}</span>}
                </label>
                <div className="flex flex-wrap gap-2">
                  {g.items.map((i) => {
                    const checked = perms.has(i.key);
                    return (
                      <label key={i.key} className={cn('inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors', checked ? 'border-primary/50 bg-primary/5' : 'hover:bg-muted/60')}>
                        <Checkbox checked={checked} onCheckedChange={(c) => toggle(i.key, c === true)} />
                        {i.key.endsWith('.view') && <Eye className="size-3.5 text-muted-foreground" />}
                        {i.label}
                        {i.sensitive && <Tip content="গোপন তথ্য — বুঝে দিন"><Badge tone="amber" className="px-1.5 py-0">গোপন</Badge></Tip>}
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
