import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, FlaskConical, MessageSquareText, MessagesSquare, Plus, RotateCcw, Send, Settings, XCircle } from 'lucide-react';
import { get, type Page } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { SmsLogRow, SmsSettings } from '@/lib/types';
import { cn, dateTime } from '@/lib/utils';
import { Can, PageHeader } from '@/components/layout';
import { Button } from '@/components/ui/core';
import { DataTable, EmptyState, FilterSelect, TableToolbar, fetchAllPages, useListState, type Column } from '@/components/data-table';
import { Code, Muted, StatCard } from '@/components/common';
import { SMS_EVENT_OPTIONS, SMS_STATUS_OPTIONS, SendSmsDialog, SmsEventBadge, SmsStatusBadge, pendingRefetch, smsEventLabel, useRetrySms } from '@/components/sms';
import { DateRange } from '../stock/Stock';
import { t } from '@/i18n';
import { C } from '@/i18n/common';
import { SM } from '@/i18n/sms';

type LogPage = Page<SmsLogRow> & { summary?: { sent30: number; parts30: number; failed7: number } };
const n = (v?: number) => (v == null ? '—' : v.toLocaleString('en-IN'));

export default function SmsLog() {
  const { can } = useAuth();
  const [sending, setSending] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const state = useListState({ defaultSort: '', filterKeys: ['status', 'event', 'from', 'to'] });
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['/sms/logs', state.params],
    queryFn: () => get<LogPage>('/sms/logs', state.params),
    placeholderData: keepPreviousData,
    refetchInterval: (q) => pendingRefetch(q.state.data?.rows),
  });
  // SMS বন্ধ/পরীক্ষা mode কিনা — শুধু settings.sms থাকলে জানা যায়
  const settings = useQuery({ queryKey: ['/sms/settings'], queryFn: () => get<SmsSettings>('/sms/settings'), enabled: can('settings.sms'), staleTime: 60_000 });
  const off = settings.data && !settings.data.enabled;
  const testMode = settings.data?.enabled && settings.data.provider === 'log';
  const { retry, busy } = useRetrySms();
  const toggle = (id: number) => setExpanded((s) => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x; });
  const s = data?.summary;

  const columns: Column<SmsLogRow>[] = [
    {
      id: 'time', header: t(SM.time), fixed: true,
      cell: (r) => <div className="whitespace-nowrap"><div className="num">{dateTime(r.createdAt)}</div><Muted>{r.createdBy ?? t(SM.auto)}</Muted></div>,
      csv: (r) => r.createdAt,
    },
    { id: 'by', header: t(SM.sentBy), defaultHidden: true, cell: (r) => <Muted className="whitespace-nowrap">{r.createdBy ?? t(SM.auto)}</Muted>, csv: (r) => r.createdBy ?? 'auto' },
    { id: 'phone', header: t(SM.phone), fixed: true, cell: (r) => <span className="num whitespace-nowrap font-medium">{r.phone}</span>, csv: (r) => r.phone },
    {
      id: 'order', header: t(SM.order),
      cell: (r) => r.order ? <Link to={`/orders?open=${r.order.id}`} onClick={(e) => e.stopPropagation()} className="hover:underline"><Code>{r.order.code}</Code></Link> : <Muted>—</Muted>,
      csv: (r) => r.order?.code,
    },
    { id: 'event', header: t(SM.type), cell: (r) => <SmsEventBadge event={r.event} />, csv: (r) => smsEventLabel(r.event) },
    {
      id: 'message', header: t(SM.message),
      cell: (r) => {
        const open = expanded.has(r.id);
        return <p title={open ? undefined : r.message} className={cn('min-w-48 max-w-xs break-words text-[13px] leading-relaxed', open ? 'whitespace-pre-wrap' : 'line-clamp-1')}>{r.message}</p>;
      },
      csv: (r) => r.message,
    },
    { id: 'parts', header: t(SM.parts), align: 'right', cell: (r) => r.parts, csv: (r) => r.parts },
    {
      id: 'status', header: t(C.status), fixed: true,
      cell: (r) => (
        <div className="min-w-24">
          <SmsStatusBadge row={r} />
          {r.status === 'failed' && r.error && <p className={cn('mt-1 max-w-56 break-words text-xs text-destructive', !expanded.has(r.id) && 'line-clamp-2')} title={r.error}>{r.error}</p>}
        </div>
      ),
      csv: (r) => r.status + (r.error ? `: ${r.error}` : ''),
    },
    {
      id: 'actions', header: '', fixed: true, align: 'right',
      cell: (r) => r.status === 'failed' && can('sms.send') ? (
        <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); retry(r.id); }} loading={busy === r.id}>{busy !== r.id && <RotateCcw />}{t(SM.retry)}</Button>
      ) : null,
    },
  ];

  const filtered = !!(state.activeFilters || state.q);
  const settingsLink = can('settings.sms') && <Button size="sm" variant={off ? 'default' : 'outline'} asChild><Link to="/settings?tab=sms"><Settings />{t(off ? SM.turnOn : SM.openSettings)}</Link></Button>;

  return (
    <>
      <PageHeader title={t(SM.logTitle)} description={t(SM.logSubtitle)}
        actions={<Can perm="sms.send"><Button onClick={() => setSending(true)}><Plus />{t(SM.sendSms)}</Button></Can>} />

      {off && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="size-4 shrink-0" /><span className="min-w-0 flex-1">{t(SM.offBanner)}</span>{settingsLink}
        </div>
      )}
      {testMode && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-violet-300 bg-violet-50 px-4 py-3 text-sm text-violet-900 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200">
          <FlaskConical className="size-4 shrink-0" /><span className="min-w-0 flex-1">{t(SM.testModeBanner)}</span>{settingsLink}
        </div>
      )}

      {/* ফোনে: ছোট এক সারি */}
      <div className="mb-4 grid grid-cols-3 divide-x rounded-xl border bg-card text-center shadow-xs sm:hidden">
        {([[SM.sent30, s?.sent30, ''], [SM.parts30, s?.parts30, ''], [SM.failed7, s?.failed7, s?.failed7 ? 'text-destructive' : '']] as const).map(([l, v, c], i) => (
          i === 2 && v ? (
            <Link key={i} to="/sms?status=failed" className="px-2 py-2.5 hover:bg-muted/40"><MiniStat label={t(l)} value={n(v)} className={c} /></Link>
          ) : <div key={i} className="px-2 py-2.5"><MiniStat label={t(l)} value={n(v)} className={c} /></div>
        ))}
      </div>
      <div className="mb-4 hidden gap-3 sm:grid sm:grid-cols-3">
        <StatCard label={t(SM.sent30)} value={n(s?.sent30)} icon={Send} loading={isLoading} />
        <StatCard label={t(SM.parts30)} value={n(s?.parts30)} icon={MessagesSquare} hint={t(SM.parts30Hint)} tone="info" loading={isLoading} />
        <StatCard label={t(SM.failed7)} value={n(s?.failed7)} icon={XCircle} tone={s?.failed7 ? 'danger' : 'default'} hint={s?.failed7 ? t(SM.failedHint) : undefined}
          loading={isLoading} to={s?.failed7 ? '/sms?status=failed' : undefined} />
      </div>

      <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(r) => r.id} storageKey="sms-log" onRowClick={(r) => toggle(r.id)} rowClassName={(r) => cn('align-top', expanded.has(r.id) && 'bg-muted/30')}
        exportCsv={{ filename: 'sms-log.csv', fetchAll: () => fetchAllPages<SmsLogRow>('/sms/logs', state.params) }}
        empty={filtered ? undefined : <EmptyState icon={<MessageSquareText className="size-5" />} title={t(SM.noSms)}
          description={t(off ? SM.noSmsOff : SM.noSmsHint)} action={settingsLink} />}
        toolbar={<TableToolbar state={state} searchPlaceholder={t(SM.searchPh)} filters={<>
          <FilterSelect state={state} name="status" placeholder={t(C.allStatus)} options={SMS_STATUS_OPTIONS} className="min-w-32" />
          <FilterSelect state={state} name="event" placeholder={t(SM.allEvents)} options={SMS_EVENT_OPTIONS} />
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
        </>} />} />

      <SendSmsDialog open={sending} onOpenChange={setSending} />
    </>
  );
}


const MiniStat = ({ label, value, className }: { label: string; value: string; className?: string }) => (
  <><div className={cn('num text-lg font-semibold', className)}>{value}</div><div className="text-[11px] leading-tight text-muted-foreground">{label}</div></>
);
