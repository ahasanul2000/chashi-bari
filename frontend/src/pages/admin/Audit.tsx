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

const METHOD: Record<string, { label: string; tone: 'green' | 'blue' | 'red' | 'violet' | 'neutral' }> = {
  POST: { label: 'তৈরি', tone: 'green' }, PUT: { label: 'বদল', tone: 'blue' }, PATCH: { label: 'বদল', tone: 'blue' },
  DELETE: { label: 'মোছা', tone: 'red' }, LOGIN: { label: 'Login', tone: 'violet' },
};

/** "/api/purchases/12/cancel" → "purchases › 12 › cancel" — পড়তে সহজ */
const prettyPath = (p: string) => p.replace(/^\/?(api\/)?/, '').split('/').filter(Boolean).join(' › ');

export default function Audit() {
  const [open, setOpen] = useState<AuditRow | null>(null);
  const state = useListState({ pageSize: 50, filterKeys: ['userId', 'from', 'to'] });
  const { data, isLoading, isFetching, error } = useServerList<AuditRow>('/audit', state);
  const users = useQuery({ queryKey: ['/users'], queryFn: () => get<User[]>('/users') });

  const columns: Column<AuditRow>[] = [
    { id: 'time', header: 'কখন', fixed: true, cell: (r) => <span className="num whitespace-nowrap">{dateTime(r.createdAt)}</span> },
    { id: 'user', header: 'কে', cell: (r) => r.userName ?? <Muted>—</Muted> },
    { id: 'method', header: 'কাজ', cell: (r) => { const m = METHOD[r.method] ?? { label: r.method, tone: 'neutral' as const }; return <Badge tone={m.tone}>{m.label}</Badge>; } },
    { id: 'path', header: 'কোথায়', fixed: true, cell: (r) => <span className="num text-[13px]">{prettyPath(r.path)}</span> },
    { id: 'status', header: 'ফল', align: 'right', cell: (r) => r.statusCode < 400 ? <Badge tone="green">সফল</Badge> : <Badge tone="red">{r.statusCode}</Badge> },
  ];

  return (
    <>
      <PageHeader title="কাজের লগ" description="কে কখন কী তৈরি, বদল বা মুছেছে — গোপন তথ্য (password, key) লুকানো থাকে" />
      <DataTable columns={columns} rows={data?.rows} total={data?.total} state={state} loading={isLoading} fetching={isFetching} error={error}
        getRowId={(r) => r.id} onRowClick={setOpen} dense
        toolbar={<TableToolbar state={state} searchPlaceholder="পথ খুঁজুন (যেমন purchases)…" filters={<>
          <FilterSelect state={state} name="userId" placeholder="সবাই" options={(users.data ?? []).map((u) => ({ value: String(u.id), label: u.name }))} />
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
        </>} />} />
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)} title="কাজের বিবরণ" description={open ? dateTime(open.createdAt) : undefined}>
        {open && (
          <div className="space-y-5">
            <InfoList items={[
              { label: 'কে', value: open.userName }, { label: 'কাজ', value: METHOD[open.method]?.label ?? open.method },
              { label: 'কোথায়', value: <span className="num">{open.path}</span>, full: true }, { label: 'ফল', value: open.statusCode },
            ]} />
            <div>
              <h4 className="mb-2 text-sm font-semibold">পাঠানো তথ্য</h4>
              <pre className="max-h-[60vh] overflow-auto rounded-lg bg-muted p-3 text-xs leading-relaxed">{open.body ? JSON.stringify(open.body, null, 2) : '—'}</pre>
            </div>
          </div>
        )}
      </Sheet>
    </>
  );
}
