import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Scale, Sigma, Wallet } from 'lucide-react';
import { errMsg, get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Account, AccountEntryRow } from '@/lib/types';
import { cn, date, dateTime, money } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Skeleton } from '@/components/ui/core';
import { DataTable, FilterSelect, TableToolbar, useListState, type Column } from '@/components/data-table';
import { Muted, StatCard } from '@/components/common';
import { DateRange } from '../stock/Stock';
import { ACCOUNT_TYPE, AccountIcon, ENTRY_KIND, kindLabel } from './shared';
import { AdjustDialog, TransferDialog } from './Accounts';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { F } from '@/i18n/finance';

interface LedgerRes { account: Account; balance: number; summary: { in: number; out: number; net: number }; rows: AccountEntryRow[]; total: number; page: number; pageSize: number }

/** লেনদেনের উৎস দলিলের link */
function refLink(r: AccountEntryRow): string | null {
  if (!r.refId) return null;
  switch (r.refType) {
    case 'expense': return `/expenses?open=${r.refId}${r.refCode ? `&q=${encodeURIComponent(r.refCode)}` : ''}`;
    case 'customer_payment': return `/customer-payments${r.refCode ? `?q=${encodeURIComponent(r.refCode)}` : ''}`;
    case 'supplier_payment': return `/supplier-payments${r.refCode ? `?q=${encodeURIComponent(r.refCode)}` : ''}`;
    case 'courier_payout': return `/cod?tab=payouts&payout=${r.refId}`;
    default: return null;
  }
}

export default function AccountLedger() {
  const { id } = useParams();
  const { can } = useAuth();
  const state = useListState({ pageSize: 50, filterKeys: ['from', 'to', 'kind'] });
  const [adjust, setAdjust] = useState(false);
  const [transfer, setTransfer] = useState(false);
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['/accounts', Number(id), 'ledger', state.params],
    queryFn: () => get<LedgerRes>(`/accounts/${id}/ledger`, state.params),
    placeholderData: keepPreviousData,
  });
  const a = data?.account;
  const filtered = !!(state.filters.from || state.filters.to || state.filters.kind || state.q);

  const columns: Column<AccountEntryRow>[] = [
    { id: 'date', header: t(C.date), fixed: true, cell: (r) => <span className="whitespace-nowrap">{date(r.date)}</span>, csv: (r) => r.date.slice(0, 10) },
    { id: 'kind', header: t(F.kind), cell: (r) => <Badge tone={ENTRY_KIND[r.kind]?.tone ?? 'neutral'}>{kindLabel(r.kind)}</Badge>, csv: (r) => kindLabel(r.kind) },
    {
      id: 'ref', header: t(F.reference), cell: (r) => {
        const to = refLink(r);
        if (!r.refCode || r.refType === 'account') return <Muted>—</Muted>;
        return to ? <Link to={to} className="num whitespace-nowrap text-xs font-medium text-primary hover:underline">{r.refCode}</Link> : <span className="num whitespace-nowrap text-xs text-muted-foreground">{r.refCode}</span>;
      }, csv: (r) => r.refCode,
    },
    { id: 'note', header: t(C.note), cell: (r) => <span className="line-clamp-2 min-w-32 max-w-72 text-muted-foreground">{r.note ?? '—'}</span>, csv: (r) => r.note },
    { id: 'in', header: t(F.inCol), align: 'right', cell: (r) => (r.amount > 0 ? <span className="text-emerald-600 dark:text-emerald-400">{money(r.amount)}</span> : ''), csv: (r) => (r.amount > 0 ? r.amount : '') },
    { id: 'out', header: t(F.outCol), align: 'right', cell: (r) => (r.amount < 0 ? <span className="text-destructive">{money(-r.amount)}</span> : ''), csv: (r) => (r.amount < 0 ? -r.amount : '') },
    { id: 'balance', header: t(F.runningBalance), align: 'right', fixed: true, cell: (r) => <span className={cn('font-medium', r.balance < 0 && 'text-destructive')}>{money(r.balance)}</span>, csv: (r) => r.balance },
    { id: 'by', header: t(C.by), defaultHidden: true, cell: (r) => <Muted>{r.createdBy ?? '—'}<br />{dateTime(r.createdAt)}</Muted>, csv: (r) => r.createdBy },
  ];

  const exportAll = async () => {
    const out: AccountEntryRow[] = [];
    for (let page = 1; page <= 20; page++) {
      const r = await get<LedgerRes>(`/accounts/${id}/ledger`, { ...state.params, page, pageSize: 500 });
      out.push(...r.rows);
      if (out.length >= r.total || !r.rows.length) break;
    }
    return out;
  };

  if (isLoading && !data) return <div className="space-y-4"><Skeleton className="h-12 w-72" /><div className="grid gap-4 sm:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div><Skeleton className="h-80" /></div>;
  if (!a) return <div className="py-24 text-center text-muted-foreground">{error ? errMsg(error) : t(C.notFound)}</div>;

  return (
    <>
      <PageHeader back="/accounts" title={a.name}
        badge={<>{a.isDefault && <Badge tone="green">{t(C.main)}</Badge>}{!a.active && <Badge>{t(C.inactive)}</Badge>}</>}
        description={<span className="flex items-center gap-2"><AccountIcon type={a.type} className="size-6 rounded-md [&_svg]:size-3.5" />{t(ACCOUNT_TYPE[a.type]?.label ?? F.typeOther)}{a.number && <span className="num">· {a.number}</span>}</span>}
        actions={can('accounts.manage') && a.active ? <>
          <Button variant="outline" onClick={() => setTransfer(true)}><ArrowLeftRight />{t(F.transfer)}</Button>
          <Button variant="outline" onClick={() => setAdjust(true)}><Scale />{t(F.adjust)}</Button>
        </> : undefined} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t(F.balanceNow)} value={<span className={cn(data.balance < 0 && 'text-destructive')}>{money(data.balance)}</span>} icon={Wallet} hint={t(F.allTime)} />
        <StatCard label={t(F.moneyIn)} value={money(data.summary.in)} icon={ArrowDownLeft} hint={filtered ? t(F.forFilter) : t(F.allTime)} />
        <StatCard label={t(F.moneyOut)} value={money(data.summary.out)} icon={ArrowUpRight} tone="danger" hint={filtered ? t(F.forFilter) : t(F.allTime)} />
        <StatCard label={t(F.net)} value={<span className={cn(data.summary.net < 0 && 'text-destructive')}>{money(data.summary.net)}</span>} icon={Sigma} tone="info" hint={filtered ? t(F.forFilter) : t(F.allTime)} />
      </div>

      <DataTable columns={columns} rows={data.rows} total={data.total} state={state} loading={false} fetching={isFetching} error={error}
        getRowId={(r) => r.id} storageKey="account-ledger" rowClassName={(r) => (r.kind === 'opening' ? 'bg-muted/30' : undefined)}
        exportCsv={{ filename: `${a.name}-ledger.csv`, fetchAll: exportAll }}
        toolbar={<TableToolbar state={state} searchPlaceholder={t(F.ledgerSearchPh)} filters={<>
          <FilterSelect state={state} name="kind" placeholder={t(F.allKinds)} options={Object.entries(ENTRY_KIND).map(([k, v]) => ({ value: k, label: t(v.label) }))} />
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
        </>} />} />

      <AdjustDialog account={adjust ? { ...a, balance: data.balance } : null} onClose={() => setAdjust(false)} />
      <TransferDialog open={transfer} onOpenChange={setTransfer} fromId={a.id} />
    </>
  );
}

