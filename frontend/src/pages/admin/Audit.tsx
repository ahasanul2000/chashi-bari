import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { get } from '@/lib/api';
import type { AuditRow, User } from '@/lib/types';
import { dateTime } from '@/lib/utils';
import { PageHeader } from '@/components/layout';
import { Badge } from '@/components/ui/core';
import { Sheet } from '@/components/ui/overlay';
import { DataTable, FilterSelect, TableToolbar, useListState, useServerList, type Column } from '@/components/data-table';
import { InfoList, Muted } from '@/components/common';
import { DateRange } from '../stock/Stock';
import { t, type Msg } from '@/i18n';
import { AD } from '@/i18n/admin';

const METHOD: Record<string, { label: Msg; tone: 'green' | 'blue' | 'red' | 'violet' | 'neutral' }> = {
  POST: { label: AD.mCreate, tone: 'green' }, PUT: { label: AD.mUpdate, tone: 'blue' }, PATCH: { label: AD.mUpdate, tone: 'blue' },
  DELETE: { label: AD.mDelete, tone: 'red' }, LOGIN: { label: AD.mLogin, tone: 'violet' },
};

/** "/api/purchases/12/cancel" → "purchases › 12 › cancel" — পড়তে সহজ */
const prettyPath = (p: string) => p.replace(/^\/?(api\/)?/, '').split('/').filter(Boolean).join(' › ');

export default function Audit() {
  const [open, setOpen] = useState<AuditRow | null>(null);
  const state = useListState({ pageSize: 50, filterKeys: ['userId', 'from', 'to'] });
  const { data, isLoading, isFetching, error } = useServerList<AuditRow>('/audit', state);
  const users = useQuery({ queryKey: ['/users'], queryFn: () => get<User[]>('/users') });

  const columns: Column<AuditRow>[] = [
    { id: 'time', header: t(AD.when), fixed: true, cell: (r) => <span className="num whitespace-nowrap">{dateTime(r.createdAt)}</span> },
    { id: 'user', header: t(AD.who), cell: (r) => r.userName ?? <Muted>—</Muted> },
    { id: 'method', header: t(AD.action), cell: (r) => { const m = METHOD[r.method]; return <Badge tone={m?.tone ?? 'neutral'}>{m ? t(m.label) : r.method}</Badge>; } },
    { id: 'path', header: t(AD.where), fixed: true, cell: (r) => <span className="num text-[13px]">{prettyPath(r.path)}</span> },
    { id: 'status', header: t(AD.result), align: 'right', cell: (r) => r.statusCode < 400 ? <Badge tone="green">{t(AD.success)}</Badge> : <Badge tone="red">{r.statusCode}</Badge> },
  ];

  return (
    <>
      <PageHeader title={t(AD.auditTitle)} description={t(AD.auditDesc)} />
      <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(r) => r.id} onRowClick={setOpen} dense
        toolbar={<TableToolbar state={state} searchPlaceholder={t(AD.pathSearch)} filters={<>
          <FilterSelect state={state} name="userId" placeholder={t(AD.everyone)} options={(users.data ?? []).map((u) => ({ value: String(u.id), label: u.name }))} />
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
        </>} />} />
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)} title={t(AD.detail)} description={open ? dateTime(open.createdAt) : undefined}>
        {open && (
          <div className="space-y-5">
            <InfoList items={[
              { label: t(AD.who), value: open.userName }, { label: t(AD.action), value: METHOD[open.method] ? t(METHOD[open.method].label) : open.method },
              { label: t(AD.where), value: <span className="num">{open.path}</span>, full: true }, { label: t(AD.result), value: open.statusCode },
            ]} />
            <div>
              <h4 className="mb-2 text-sm font-semibold">{t(AD.sentData)}</h4>
              <pre className="max-h-[60vh] overflow-auto rounded-lg bg-muted p-3 text-xs leading-relaxed">{open.body ? JSON.stringify(open.body, null, 2) : '—'}</pre>
            </div>
          </div>
        )}
      </Sheet>
    </>
  );
}
