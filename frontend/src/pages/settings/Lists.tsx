import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { del, errMsg, get, post, put } from '@/lib/api';
import { useInvalidate, useLookups } from '@/lib/queries';
import type { Lookup } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Badge, Button, Card, CardHeader, Input, Skeleton, Switch } from '@/components/ui/core';
import { useConfirm } from '@/components/ui/overlay';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { ST } from '@/i18n/admin';

export default function ListsSettings() {
  const types = useQuery({ queryKey: ['/lookups/types'], queryFn: () => get<{ type: string; label: string }[]>('/lookups/types'), staleTime: Infinity });
  const [sp] = useSearchParams();
  const [type, setType] = useState<string>(sp.get('type') || 'category');
  const current = types.data?.find((t) => t.type === type);
  return (
    <div className="grid gap-4 md:grid-cols-[13rem_1fr]">
      <Card className="h-fit p-1.5">
        {types.data?.map((t) => (
          <button key={t.type} type="button" onClick={() => setType(t.type)}
            className={cn('flex w-full rounded-md px-3 py-2 text-left text-sm transition-colors', t.type === type ? 'bg-secondary font-medium text-secondary-foreground' : 'hover:bg-muted')}>
            {t.label}
          </button>
        ))}
      </Card>
      {current && <LookupEditor key={type} type={type} label={current.label} />}
    </div>
  );
}

function LookupEditor({ type, label }: { type: string; label: string }) {
  const { list, isLoading } = useLookups(type, { includeInactive: true });
  const invalidate = useInvalidate();
  const confirm = useConfirm();
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ id: number; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const sorted = [...list].sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, 'bn'));

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); await invalidate('/lookups'); if (ok) toast.success(ok); return true; } catch (e) { toast.error(errMsg(e)); return false; } finally { setBusy(false); }
  };
  const add = async () => {
    const l = draft.trim(); if (!l) return;
    if (await run(() => post('/lookups', { type, label: l, sortOrder: (sorted.at(-1)?.sortOrder ?? 0) + 1 }), t(ST.addedX(l)))) setDraft('');
  };
  const save = async () => {
    if (!editing?.label.trim()) return;
    if (await run(() => put(`/lookups/${editing.id}`, { type, label: editing.label.trim() }))) setEditing(null);
  };
  const move = (i: number, dir: -1 | 1) => {
    const a = sorted[i], b = sorted[i + dir]; if (!b) return;
    // সাজানোর ক্রম ঠিক রাখতে দুটোর জায়গা বদল (একই মান থাকলে আলাদা করা)
    const ao = a.sortOrder === b.sortOrder ? i : a.sortOrder, bo = a.sortOrder === b.sortOrder ? i + dir : b.sortOrder;
    run(() => Promise.all([put(`/lookups/${a.id}`, { type, label: a.label, sortOrder: bo }), put(`/lookups/${b.id}`, { type, label: b.label, sortOrder: ao })]));
  };
  const remove = async (l: Lookup) => {
    if (await confirm({ title: t(ST.deleteX(l.label)), description: t(ST.lookupDeleteHint), tone: 'danger', confirmText: t(C.delete) })) run(() => del(`/lookups/${l.id}`), t(ST.deleted));
  };

  return (
    <Card>
      <CardHeader title={label} description={t(ST.listsDesc)} />
      <div className="p-4">
        <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t(ST.newX(label.replace(/^পণ্যের /, '')))} maxLength={80} />
          <Button type="submit" disabled={!draft.trim()} loading={busy && !!draft}><Plus />{t(C.add)}</Button>
        </form>
        {isLoading ? <Skeleton className="h-40" /> : (
          <ul className="divide-y rounded-lg border">
            {sorted.map((l, i) => (
              <li key={l.id} className={cn('flex items-center gap-2 px-3 py-2', !l.active && 'bg-muted/40')}>
                <div className="flex flex-col">
                  <button type="button" disabled={i === 0 || busy} onClick={() => move(i, -1)} className="text-muted-foreground hover:text-foreground disabled:opacity-20" aria-label={t(ST.moveUp)}><ArrowUp className="size-3.5" /></button>
                  <button type="button" disabled={i === sorted.length - 1 || busy} onClick={() => move(i, 1)} className="text-muted-foreground hover:text-foreground disabled:opacity-20" aria-label={t(ST.moveDown)}><ArrowDown className="size-3.5" /></button>
                </div>
                {editing?.id === l.id ? (
                  <form className="flex flex-1 gap-1" onSubmit={(e) => { e.preventDefault(); save(); }}>
                    <Input autoFocus value={editing.label} onChange={(e) => setEditing({ ...editing, label: e.target.value })} className="h-8" onKeyDown={(e) => e.key === 'Escape' && setEditing(null)} />
                    <Button type="submit" size="icon-sm" aria-label={t(C.save)}><Check /></Button>
                    <Button type="button" variant="ghost" size="icon-sm" onClick={() => setEditing(null)} aria-label={t(C.cancel)}><X /></Button>
                  </form>
                ) : (
                  <>
                    <span className={cn('flex-1 text-sm', !l.active && 'text-muted-foreground')}>{l.label}</span>
                    {!l.active && <Badge>{t(C.inactive)}</Badge>}
                    <Switch checked={l.active} disabled={busy} onCheckedChange={(a) => run(() => put(`/lookups/${l.id}`, { type, label: l.label, active: a }))} aria-label={t(C.active)} />
                    <Button variant="ghost" size="icon-sm" onClick={() => setEditing({ id: l.id, label: l.label })} aria-label={t(ST.rename)}><Pencil className="text-muted-foreground" /></Button>
                    <Button variant="ghost" size="icon-sm" onClick={() => remove(l)} aria-label={t(C.delete)}><Trash2 className="text-muted-foreground" /></Button>
                  </>
                )}
              </li>
            ))}
            {!sorted.length && <li className="px-3 py-8 text-center text-sm text-muted-foreground">{t(C.nothingYet)}</li>}
          </ul>
        )}
      </div>
    </Card>
  );
}
