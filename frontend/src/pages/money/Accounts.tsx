import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { ArrowLeftRight, ArrowRight, Ban, MoreHorizontal, Pencil, Plus, Scale, Star, Wallet } from 'lucide-react';
import { errMsg, post, put } from '@/lib/api';
import { DatePicker } from '@/components/ui/date-picker';
import { useAuth } from '@/lib/auth';
import { useAccounts, useAction, useInvalidate } from '@/lib/queries';
import type { Account, AccountTransfer } from '@/lib/types';
import { cn, date, money, today } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardHeader, Label, Skeleton, Switch, Textarea } from '@/components/ui/core';
import { Dialog, LineTabs, Menu, MenuContent, MenuItem, MenuTrigger, useConfirm } from '@/components/ui/overlay';
import { DataTable, EmptyState, useListState, useServerList, type Column } from '@/components/data-table';
import { DateField, Field, MoneyField, NumberInput, SelectField, SwitchField, TextField, TextareaField, applyServerError } from '@/components/form';
import { Code, Muted } from '@/components/common';
import { ACCOUNT_TYPE, AccountIcon } from './shared';
import { t, zm } from '@/i18n';
import { C } from '@/i18n/common';
import { F } from '@/i18n/finance';

const INVALIDATE = ['/accounts', '/account-transfers', '/dashboard', '/reports', '/expenses'];

export default function Accounts() {
  const { can } = useAuth();
  const [showInactive, setShowInactive] = useState(false);
  const acc = useAccounts({ includeInactive: true });
  const list = acc.list.filter((a) => showInactive || a.active);
  const total = acc.list.filter((a) => a.active).reduce((s, a) => s + (a.balance ?? 0), 0);
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [adjusting, setAdjusting] = useState<Account | null>(null);
  const [transfer, setTransfer] = useState(false);
  const manage = can('accounts.manage');

  return (
    <>
      <PageHeader title={t(F.accountsTitle)} description={t(F.accountsSubtitle)}
        actions={<Can perm="accounts.manage">
          <Button variant="outline" onClick={() => setTransfer(true)} disabled={acc.list.filter((a) => a.active).length < 2}><ArrowLeftRight />{t(F.transfer)}</Button>
          <Button onClick={() => setEditing('new')}><Plus />{t(F.addAccount)}</Button>
        </Can>} />

      <Card className="mb-5 flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-4">
          <span className="flex size-12 items-center justify-center rounded-xl bg-secondary text-primary"><Wallet className="size-6" /></span>
          <div>
            <p className="text-[13px] font-medium text-muted-foreground">{t(F.totalBalance)}</p>
            {acc.isLoading ? <Skeleton className="mt-1 h-8 w-40" /> : <p className={cn('text-3xl font-semibold tracking-tight', total < 0 && 'text-destructive')}>{money(total)}</p>}
            <p className="text-xs text-muted-foreground">{t(F.activeAccountsX(acc.list.filter((a) => a.active).length))}</p>
          </div>
        </div>
        {acc.list.some((a) => !a.active) && (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
            <Switch checked={showInactive} onCheckedChange={setShowInactive} />{t(F.showInactive)}
          </label>
        )}
      </Card>

      {acc.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-36" />)}</div>
      ) : list.length === 0 ? (
        <Card className="py-14"><EmptyState icon={<Wallet className="size-5" />} title={t(F.noAccounts)} description={t(F.noAccountsHint)}
          action={manage && <Button size="sm" onClick={() => setEditing('new')}><Plus />{t(F.addAccount)}</Button>} /></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((a) => <AccountCard key={a.id} a={a} manage={manage} onEdit={() => setEditing(a)} onAdjust={() => setAdjusting(a)} />)}
        </div>
      )}

      <div className="mt-8"><TransfersTable /></div>

      <AccountDialog value={editing} onClose={() => setEditing(null)} />
      <AdjustDialog account={adjusting} onClose={() => setAdjusting(null)} />
      <TransferDialog open={transfer} onOpenChange={setTransfer} />
    </>
  );
}

function AccountCard({ a, manage, onEdit, onAdjust }: { a: Account; manage: boolean; onEdit: () => void; onAdjust: () => void }) {
  const bal = a.balance ?? 0;
  return (
    <Card className={cn('group relative p-5 transition-shadow hover:border-primary/30 hover:shadow-md', !a.active && 'opacity-60')}>
      <Link to={`/accounts/${a.id}`} className="absolute inset-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40" aria-label={a.name} />
      <div className="flex items-start gap-3">
        <AccountIcon type={a.type} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 font-medium">
            <span className="truncate">{a.name}</span>
            {a.isDefault && <Badge tone="green"><Star />{t(C.main)}</Badge>}
            {!a.active && <Badge>{t(C.inactive)}</Badge>}
          </div>
          <p className="truncate text-xs text-muted-foreground">{t(ACCOUNT_TYPE[a.type]?.label ?? F.typeOther)}{a.number && <span className="num"> · {a.number}</span>}</p>
        </div>
        {manage && (
          <Menu>
            <MenuTrigger asChild><Button variant="ghost" size="icon-sm" className="relative z-[1] -mr-2 -mt-1" aria-label={t(C.more)}><MoreHorizontal /></Button></MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={onEdit}><Pencil />{t(C.edit)}</MenuItem>
              {a.active && <MenuItem onSelect={onAdjust}><Scale />{t(F.adjust)}</MenuItem>}
            </MenuContent>
          </Menu>
        )}
      </div>
      <p className={cn('mt-4 truncate text-2xl font-semibold tracking-tight', bal < 0 && 'text-destructive')}>{money(bal)}</p>
      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{bal < 0 ? <span className="text-destructive">{t(F.negativeBalance)}</span> : a.lastDate ? t(F.lastActivityX(date(a.lastDate))) : t(F.noActivity)}</span>
        <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
      </div>
    </Card>
  );
}

/* ───────── account যোগ/সম্পাদনা ───────── */
const accSchema = z.object({
  name: z.string().trim().min(1, zm(F.accountNameRequired)).max(80), type: z.enum(['cash', 'mobile', 'bank', 'other']),
  number: z.string().max(60), note: z.string().max(500), isDefault: z.boolean(), active: z.boolean(),
  openingBalance: z.string(), openingDate: z.string(),
});

function AccountDialog({ value, onClose }: { value: Account | 'new' | null; onClose: () => void }) {
  const a = value && value !== 'new' ? value : null;
  const invalidate = useInvalidate();
  const form = useForm({ resolver: zodResolver(accSchema), defaultValues: { name: '', type: 'cash' as Account['type'], number: '', note: '', isDefault: false, active: true, openingBalance: '', openingDate: today() } });
  useEffect(() => {
    if (value) form.reset({ name: a?.name ?? '', type: a?.type ?? 'mobile', number: a?.number ?? '', note: a?.note ?? '', isDefault: a?.isDefault ?? false, active: a?.active ?? true, openingBalance: '', openingDate: today() });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = form.handleSubmit(async (v) => {
    const body = { name: v.name, type: v.type, number: v.number || null, note: v.note || null, isDefault: v.isDefault };
    try {
      if (a) await put(`/accounts/${a.id}`, { ...body, active: v.active });
      else await post('/accounts', { ...body, openingBalance: Number(v.openingBalance) || 0, openingDate: v.openingDate || today() });
      await invalidate('/accounts', '/dashboard');
      toast.success(t(a ? F.accountUpdated : F.accountAdded));
      onClose();
    } catch (e) { applyServerError(form, e); }
  });

  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()} title={a ? t(F.editAccountX(a.name)) : t(F.addAccount)}
      footer={<><Button variant="outline" onClick={onClose}>{t(C.cancel)}</Button><Button onClick={submit} loading={form.formState.isSubmitting}>{t(C.save)}</Button></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField form={form} name="name" label={t(F.accountName)} required autoFocus placeholder={t(F.accountNamePh)} />
          <SelectField form={form} name="type" label={t(F.accountType)} options={(['cash', 'mobile', 'bank', 'other'] as const).map((k) => ({ value: k, label: t(ACCOUNT_TYPE[k].label) }))} />
        </div>
        <TextField form={form} name="number" label={t(F.accountNumber)} placeholder={t(F.accountNumberPh)} inputClassName="num" />
        {!a && (
          <div className="grid gap-4 sm:grid-cols-2">
            <MoneyField form={form} name="openingBalance" label={t(F.openingBalance)} hint={t(F.openingBalanceHint)} />
            <DateField form={form} name="openingDate" label={t(F.openingDate)} />
          </div>
        )}
        <TextareaField form={form} name="note" label={t(C.note)} rows={2} />
        <div className="grid gap-2 sm:grid-cols-2">
          <SwitchField form={form} name="isDefault" label={t(F.defaultAcc)} hint={t(F.defaultAccHint)} disabled={a?.isDefault} />
          {a && <SwitchField form={form} name="active" label={t(C.isActive)} hint={t(F.activeAccHint)} disabled={a.isDefault} />}
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/* ───────── transfer ───────── */
const trSchema = z.object({
  fromAccountId: z.string().min(1, zm(F.chooseAccount)), toAccountId: z.string().min(1, zm(F.chooseAccount)), date: z.string().min(1),
  amount: z.string().refine((v) => Number(v) > 0, zm(F.amountRequired)), fee: z.string(), note: z.string().max(500),
}).refine((v) => v.fromAccountId !== v.toAccountId, { path: ['toAccountId'], ...zm(F.sameAccount) });

export function TransferDialog({ open, onOpenChange, fromId }: { open: boolean; onOpenChange: (o: boolean) => void; fromId?: number }) {
  const acc = useAccounts();
  const invalidate = useInvalidate();
  const form = useForm({ resolver: zodResolver(trSchema), defaultValues: { fromAccountId: '', toAccountId: '', date: today(), amount: '', fee: '', note: '' } });
  useEffect(() => {
    if (!open) return;
    const from = fromId ? String(fromId) : acc.list.find((a) => a.type === 'mobile')?.id.toString() ?? acc.defaultId;
    const to = acc.list.find((a) => String(a.id) !== from && (a.type === 'cash' || a.isDefault))?.id.toString() ?? acc.list.find((a) => String(a.id) !== from)?.id.toString() ?? '';
    form.reset({ fromAccountId: from, toAccountId: to, date: today(), amount: '', fee: '', note: '' });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = form.watch();
  const amount = Number(v.amount) || 0, fee = Number(v.fee) || 0;
  const from = acc.list.find((a) => String(a.id) === v.fromAccountId);
  const opts = acc.list.map((a) => ({ value: String(a.id), label: a.name, hint: a.balance != null ? money(a.balance) : undefined }));

  const submit = form.handleSubmit(async (x) => {
    try {
      const r = await post<{ code: string }>('/account-transfers', { date: x.date, fromAccountId: Number(x.fromAccountId), toAccountId: Number(x.toAccountId), amount: Number(x.amount), fee: Number(x.fee) || 0, note: x.note || null });
      await invalidate(...INVALIDATE);
      toast.success(t(F.transferDone(r.code)));
      onOpenChange(false);
    } catch (e) { applyServerError(form, e); }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(F.transferTitle)} description={t(F.transferDesc)}
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>{t(C.cancel)}</Button><Button onClick={submit} loading={form.formState.isSubmitting}><ArrowLeftRight />{t(F.transfer)}</Button></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid items-start gap-4 sm:grid-cols-[1fr_auto_1fr]">
          <SelectField form={form} name="fromAccountId" label={t(F.fromAccount)} required options={opts} />
          <ArrowRight className="mx-auto hidden size-4 text-muted-foreground sm:mt-9 sm:block" />
          <SelectField form={form} name="toAccountId" label={t(F.toAccount)} required options={opts} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <MoneyField form={form} name="amount" label={t(C.amount)} required />
          <MoneyField form={form} name="fee" label={t(F.fee)} hint={t(F.feeHint)} />
          <DateField form={form} name="date" required />
        </div>
        {amount > 0 && (
          <div className={cn('rounded-lg bg-muted px-3 py-2 text-sm', from?.balance != null && from.balance < amount + fee && 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200')}>
            <span className="num">{t(F.transferPreview(money(amount + fee), money(amount)))}</span>
          </div>
        )}
        <TextareaField form={form} name="note" label={t(C.note)} rows={2} />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/* ───────── হিসাব মেলানো ───────── */
export function AdjustDialog({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const invalidate = useInvalidate();
  const [mode, setMode] = useState<'count' | 'diff'>('count');
  const [counted, setCounted] = useState('');
  const [diffStr, setDiffStr] = useState('');
  const [d, setD] = useState(today());
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (account) { setMode('count'); setCounted(''); setDiffStr(''); setD(today()); setNote(''); setTouched(false); } }, [account]);
  const book = account?.balance ?? 0;
  const diff = useMemo(() => {
    if (mode === 'count') return counted === '' ? null : Math.round((Number(counted) - book) * 100) / 100;
    return diffStr === '' || diffStr === '-' ? null : Number(diffStr);
  }, [mode, counted, diffStr, book]);

  const save = async () => {
    setTouched(true);
    if (!diff || !note.trim() || !account) return;
    setBusy(true);
    try {
      await post(`/accounts/${account.id}/adjust`, { date: d, amount: diff, note: note.trim() });
      await invalidate(...INVALIDATE);
      toast.success(t(F.adjusted));
      onClose();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <Dialog open={!!account} onOpenChange={(o) => !o && onClose()} title={account ? t(F.adjustTitle(account.name)) : ''} description={t(F.adjustDesc)}
      footer={<><Button variant="outline" onClick={onClose}>{t(C.cancel)}</Button><Button onClick={save} loading={busy} disabled={!diff}>{t(F.adjustSave)}</Button></>}>
      <div className="space-y-4">
        <LineTabs value={mode} onChange={(m) => setMode(m as 'count' | 'diff')} items={[{ value: 'count', label: t(F.modeCount) }, { value: 'diff', label: t(F.modeDiff) }]} />
        <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm">
          <span className="text-muted-foreground">{t(F.bookBalance)}</span><span className="num font-semibold">{money(book)}</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {mode === 'count' ? (
            <Field label={t(F.countedAmount)} required htmlFor="adj-count">
              <NumberInput id="adj-count" value={counted} onChange={setCounted} prefix="৳" autoFocus placeholder="0" />
            </Field>
          ) : (
            <Field label={t(F.difference)} hint={t(F.differenceHint)} required htmlFor="adj-diff">
              <NumberInput id="adj-diff" value={diffStr} onChange={setDiffStr} prefix="৳" allowNegative autoFocus placeholder="+/−" />
            </Field>
          )}
          <Field label={t(C.date)}>
            <DateInline value={d} onChange={setD} />
          </Field>
        </div>
        {diff != null && (
          <div className={cn('flex items-center justify-between rounded-lg border px-3 py-2.5 text-sm',
            diff > 0 ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40' : diff < 0 ? 'border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40' : '')}>
            <span>{diff === 0 ? t(F.noDifference) : diff > 0 ? t(F.surplus) : t(F.shortage)}</span>
            {diff !== 0 && <span className={cn('num font-semibold', diff > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-destructive')}>{diff > 0 ? '+' : '−'} {money(Math.abs(diff))}</span>}
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="adj-note">{t(F.adjustReason)}<span className="ml-0.5 text-destructive">*</span></Label>
          <Textarea id="adj-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={t(F.adjustReasonPh)} aria-invalid={(touched && !note.trim()) || undefined} className="min-h-16" />
          {touched && !note.trim() && <p className="text-xs font-medium text-destructive">{t(F.reasonRequired)}</p>}
        </div>
      </div>
    </Dialog>
  );
}

function DateInline({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <DatePicker value={value} onChange={(v) => onChange(v || today())} max={today()} aria-label={t(C.date)} />;
}

/* ───────── transfer-এর তালিকা ───────── */
function TransfersTable() {
  const { can } = useAuth();
  const confirm = useConfirm();
  const state = useListState({ prefix: 't', pageSize: 10 });
  const { data, isLoading, isFetching, error } = useServerList<AccountTransfer>('/account-transfers', state);
  const voidTr = useAction(({ id, reason }: { id: number; reason: string }) => post(`/account-transfers/${id}/void`, { reason }), { invalidate: INVALIDATE, success: t(F.voidedToast) });
  const columns: Column<AccountTransfer>[] = [
    { id: 'code', header: t(C.number), cell: (x) => <Code>{x.code}</Code> },
    { id: 'date', header: t(C.date), cell: (x) => <span className="whitespace-nowrap">{date(x.date)}</span> },
    { id: 'route', header: `${t(F.fromAccount)} → ${t(F.toAccount)}`, cell: (x) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium">{x.fromAccount.name}<ArrowRight className="size-3.5 text-muted-foreground" />{x.toAccount.name}</span> },
    { id: 'amount', header: t(C.amount), align: 'right', cell: (x) => <span className={cn('font-semibold', x.voidedAt && 'text-muted-foreground line-through')}>{money(x.amount)}</span> },
    { id: 'fee', header: t(F.fee), align: 'right', cell: (x) => (x.fee ? money(x.fee) : <Muted>—</Muted>) },
    { id: 'note', header: t(C.note), cell: (x) => <span className="line-clamp-1 max-w-56 text-muted-foreground">{x.voidedAt ? t(F.voidedX(x.voidReason ?? '')) : x.note ?? '—'}</span> },
    { id: 'status', header: '', cell: (x) => (x.voidedAt ? <Badge tone="red">{t(F.voided)}</Badge> : null) },
    {
      id: 'actions', header: '', align: 'right',
      cell: (x) => !x.voidedAt && can('accounts.manage') ? (
        <Button variant="ghost" size="icon-sm" aria-label={t(F.voidAction)} onClick={async () => {
          const r = await confirm({ title: t(F.voidTransferTitle(x.code)), description: t(F.voidTransferDesc), tone: 'danger', confirmText: t(F.voidAction), reason: { label: t(C.reason), placeholder: t(F.voidReasonPh) } });
          if (r) voidTr.mutate({ id: x.id, reason: r.reason });
        }}><Ban className="text-muted-foreground" /></Button>
      ) : null,
    },
  ];
  return (
    <Card className="overflow-hidden">
      <CardHeader title={t(F.recentTransfers)} description={t(F.recentTransfersDesc)} />
      <div className="p-4">
        <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error} getRowId={(x) => x.id} dense
          rowClassName={(x) => (x.voidedAt ? 'opacity-60' : undefined)}
          empty={<EmptyState icon={<ArrowLeftRight className="size-5" />} title={t(F.noTransfers)} />} />
      </div>
    </Card>
  );
}
