import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Columns3, Download, Inbox, Loader2, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { get, errMsg, type Page } from '@/lib/api';
import { cn, downloadCsv } from '@/lib/utils';
import { Button, Checkbox, Input, Skeleton } from './ui/core';
import { Menu, MenuCheckItem, MenuContent, MenuLabel, MenuTrigger, Select } from './ui/overlay';
import { useDebounced } from './ui/combobox';
import { t } from '@/i18n';
import { C } from '@/i18n/common';

export interface Column<T> {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** server-এর sort নাম; দিলে কলাম sort করা যায় */
  sortKey?: string;
  /** client-side তালিকায় sort করার মান */
  sortValue?: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right' | 'center';
  className?: string;
  headClassName?: string;
  /** কলাম লুকানো যাবে না */
  fixed?: boolean;
  defaultHidden?: boolean;
  /** CSV export-এ মান; না দিলে কলাম export হবে না */
  csv?: (row: T) => string | number | null | undefined;
  csvHeader?: string;
}

/* ───────── অবস্থা: URL-এ রাখা হয় ───────── */
export interface ListState {
  page: number; pageSize: number; sort: string; q: string;
  filters: Record<string, string>;
  setPage: (p: number) => void; setPageSize: (n: number) => void; setSort: (s: string) => void; setQ: (q: string) => void;
  setFilter: (k: string, v: string) => void; reset: () => void;
  /** একসাথে কয়েকটা (q সহ) বদলাতে */
  setFilters: (patch: Record<string, string>) => void;
  /** API-তে পাঠানোর params */
  params: Record<string, string | number>;
  activeFilters: number;
}

export function useListState({ prefix = '', defaultSort = '', pageSize: defPageSize = 25, filterKeys = [] as string[] } = {}): ListState {
  const [sp, setSp] = useSearchParams();
  const k = (n: string) => (prefix ? `${prefix}.${n}` : n);
  const page = Math.max(1, Number(sp.get(k('page'))) || 1);
  const pageSize = Number(sp.get(k('size'))) || defPageSize;
  const sort = sp.get(k('sort')) ?? defaultSort;
  const q = sp.get(k('q')) ?? '';
  const filters = Object.fromEntries(filterKeys.map((f) => [f, sp.get(k(f)) ?? '']));

  const update = useCallback((patch: Record<string, string | number | null>, resetPage = true) => {
    setSp((prev) => {
      const n = new URLSearchParams(prev);
      for (const [key, v] of Object.entries(patch)) {
        if (v === null || v === '' || v === undefined) n.delete(k(key)); else n.set(k(key), String(v));
      }
      if (resetPage) n.delete(k('page'));
      return n;
    }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setSp, prefix]);

  const dq = useDebounced(q, 300);
  const params: Record<string, string | number> = { page, pageSize };
  if (sort) params.sort = sort;
  if (dq.trim()) params.q = dq.trim();
  for (const [f, v] of Object.entries(filters)) if (v) params[f] = v;

  return {
    page, pageSize, sort, q, filters, params,
    activeFilters: Object.values(filters).filter(Boolean).length,
    setPage: (p) => update({ page: p > 1 ? p : null }, false),
    setPageSize: (n) => update({ size: n === defPageSize ? null : n }),
    setSort: (s) => update({ sort: s === defaultSort ? null : s }),
    setQ: (v) => update({ q: v }),
    setFilter: (f, v) => update({ [f]: v }),
    setFilters: (patch) => update(patch),
    reset: () => update(Object.fromEntries(['q', ...filterKeys].map((x) => [x, null]))),
  };
}

/** Server থেকে পাতা-ভিত্তিক তালিকা আনে */
export function useServerList<T>(url: string, state: ListState, extra: Record<string, unknown> = {}, enabled = true) {
  const params = { ...state.params, ...extra };
  return useQuery({
    queryKey: [url, params],
    queryFn: () => get<Page<T>>(url, params),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** সব তথ্য একবারে আসে এমন ছোট তালিকার জন্য: খোঁজা, sort, পাতা — সব browser-এ */
export function useClientList<T>(rows: T[] | undefined, columns: Column<T>[], state: ListState, searchText?: (r: T) => string) {
  return useMemo(() => {
    let r = rows ?? [];
    const q = state.q.trim().toLowerCase();
    if (q && searchText) r = r.filter((x) => searchText(x).toLowerCase().includes(q));
    const [sk, sd] = state.sort.split(':');
    const col = columns.find((c) => (c.sortKey ?? c.id) === sk && c.sortValue);
    if (col?.sortValue) {
      const dir = sd === 'desc' ? -1 : 1;
      r = [...r].sort((a, b) => {
        const va = col.sortValue!(a), vb = col.sortValue!(b);
        if (va == null) return 1; if (vb == null) return -1;
        return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'bn')) * dir;
      });
    }
    const total = r.length;
    return { rows: r.slice((state.page - 1) * state.pageSize, state.page * state.pageSize), total, all: r };
  }, [rows, columns, state.q, state.sort, state.page, state.pageSize, searchText]);
}

function useColumnVisibility(storageKey: string | undefined, columns: Column<any>[]) {
  const key = storageKey ? `cb.cols.${storageKey}` : null;
  const [hidden, setHidden] = useState<Set<string>>(() => {
    const saved = key ? localStorage.getItem(key) : null;
    if (saved) try { return new Set(JSON.parse(saved)); } catch { /* ignore */ }
    return new Set(columns.filter((c) => c.defaultHidden).map((c) => c.id));
  });
  useEffect(() => { if (key) localStorage.setItem(key, JSON.stringify([...hidden])); }, [key, hidden]);
  const toggle = (id: string) => setHidden((h) => { const n = new Set(h); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return { hidden, toggle };
}

/* ───────── Toolbar ───────── */
export function TableToolbar({ state, searchPlaceholder, filters, actions, search = true }: {
  state: ListState; searchPlaceholder?: string; filters?: ReactNode; actions?: ReactNode; search?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {search && (
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={state.q} onChange={(e) => state.setQ(e.target.value)} placeholder={searchPlaceholder ?? t(C.search)} className="pl-9 pr-8" />
          {state.q && (
            <button type="button" onClick={() => state.setQ('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground" aria-label={t(C.clearSearch)}>
              <X className="size-4" />
            </button>
          )}
        </div>
      )}
      {filters}
      {(state.activeFilters > 0 || state.q) && (
        <Button variant="ghost" size="sm" onClick={state.reset} className="text-muted-foreground"><X />{t(C.clear)}</Button>
      )}
      <div className="ml-auto flex items-center gap-2">{actions}</div>
    </div>
  );
}

/** Toolbar-এর ভেতরে ছোট filter select */
export function FilterSelect({ state, name, options, placeholder, className }: {
  state: ListState; name: string; options: { value: string; label: ReactNode }[]; placeholder: string; className?: string;
}) {
  return <Select value={state.filters[name]} onChange={(v) => state.setFilter(name, v)} options={options} placeholder={placeholder} clearable className={cn('w-auto min-w-36', className)} />;
}

/* ───────── Table ───────── */
export function DataTable<T>({
  columns, rows, total, state, loading, fetching, error, getRowId, onRowClick, rowClassName,
  selectable, bulkActions, storageKey, exportCsv, empty, toolbar, footer, dense,
}: {
  columns: Column<T>[]; rows: T[] | undefined; total: number | undefined; state: ListState;
  loading?: boolean; fetching?: boolean; error?: unknown;
  getRowId: (r: T) => string | number; onRowClick?: (r: T) => void; rowClassName?: (r: T) => string | undefined;
  selectable?: boolean; bulkActions?: (selected: T[], clear: () => void) => ReactNode;
  storageKey?: string;
  /** সব পাতার তথ্য এনে CSV বানায় */
  exportCsv?: { filename: string; fetchAll: () => Promise<T[]> };
  empty?: ReactNode; toolbar?: ReactNode; footer?: ReactNode; dense?: boolean;
}) {
  const { hidden, toggle } = useColumnVisibility(storageKey, columns);
  const visible = columns.filter((c) => !hidden.has(c.id));
  const [selected, setSelected] = useState<Map<string | number, T>>(new Map());
  const [exporting, setExporting] = useState(false);
  const data = rows ?? [];
  const ids = data.map(getRowId);
  const allOnPage = ids.length > 0 && ids.every((id) => selected.has(id));
  const someOnPage = ids.some((id) => selected.has(id));
  const clear = () => setSelected(new Map());

  const [sk, sd] = state.sort.split(':');
  const onSort = (c: Column<T>) => {
    const key = c.sortKey ?? c.id;
    state.setSort(sk === key ? `${key}:${sd === 'asc' ? 'desc' : 'asc'}` : `${key}:${c.align === 'right' ? 'desc' : 'asc'}`);
  };
  const sortable = (c: Column<T>) => !!(c.sortKey || c.sortValue);

  const doExport = async () => {
    if (!exportCsv) return;
    setExporting(true);
    try {
      const all = await exportCsv.fetchAll();
      const cols = columns.filter((c) => c.csv);
      downloadCsv(exportCsv.filename, cols.map((c) => c.csvHeader ?? (typeof c.header === 'string' ? c.header : c.id)), all.map((r) => cols.map((c) => c.csv!(r))));
      toast.success(t(C.exported(all.length)));
    } catch (e) { toast.error(errMsg(e)); } finally { setExporting(false); }
  };

  const pad = dense ? 'px-3 py-1.5' : 'px-3 py-2.5';
  const hideable = columns.filter((c) => !c.fixed);

  return (
    <div className="space-y-3">
      {(toolbar || hideable.length > 0 || exportCsv) && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">{toolbar}</div>
          {exportCsv && (
            <Button variant="outline" size="sm" onClick={doExport} loading={exporting}>{!exporting && <Download />}CSV</Button>
          )}
          {storageKey && hideable.length > 2 && (
            <Menu>
              <MenuTrigger asChild><Button variant="outline" size="sm"><Columns3 />{t(C.columns)}</Button></MenuTrigger>
              <MenuContent>
                <MenuLabel>{t(C.whichColumns)}</MenuLabel>
                {hideable.map((c) => (
                  <MenuCheckItem key={c.id} checked={!hidden.has(c.id)} onCheckedChange={() => toggle(c.id)} onSelect={(e) => e.preventDefault()}>
                    {c.header}
                  </MenuCheckItem>
                ))}
              </MenuContent>
            </Menu>
          )}
        </div>
      )}

      {selectable && selected.size > 0 && bulkActions && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm animate-in">
          <span className="font-medium">{t(C.selectedCount(selected.size))}</span>
          <div className="flex flex-wrap gap-2">{bulkActions([...selected.values()], clear)}</div>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={clear}>{t(C.deselect)}</Button>
        </div>
      )}

      <div className="relative overflow-hidden rounded-xl border bg-card shadow-xs">
        {fetching && !loading && <div className="absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden bg-primary/10"><div className="h-full w-1/3 animate-[slide_1s_ease-in-out_infinite] bg-primary" /></div>}
        <div className="overflow-x-auto">
          <table className="w-full caption-bottom text-sm">
            <thead className="sticky top-0 z-[1] bg-muted/60 backdrop-blur">
              <tr className="border-b">
                {selectable && (
                  <th className="w-10 px-3">
                    <Checkbox aria-label={t(C.allOnPage)} checked={allOnPage ? true : someOnPage ? 'indeterminate' : false}
                      onCheckedChange={(v) => setSelected((s) => { const n = new Map(s); data.forEach((r) => (v ? n.set(getRowId(r), r) : n.delete(getRowId(r)))); return n; })} />
                  </th>
                )}
                {visible.map((c) => {
                  const key = c.sortKey ?? c.id;
                  const active = sk === key;
                  return (
                    <th key={c.id} className={cn('h-10 whitespace-nowrap px-3 text-left align-middle text-xs font-semibold uppercase tracking-wide text-muted-foreground',
                      c.align === 'right' && 'text-right', c.align === 'center' && 'text-center', c.headClassName)}
                      aria-sort={active ? (sd === 'desc' ? 'descending' : 'ascending') : undefined}>
                      {sortable(c) ? (
                        <button type="button" onClick={() => onSort(c)} className={cn('-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 normal-case tracking-normal text-[13px] hover:bg-accent hover:text-foreground', active && 'text-foreground', c.align === 'right' && 'flex-row-reverse')}>
                          {c.header}
                          {active ? (sd === 'desc' ? <ArrowDown className="size-3.5" /> : <ArrowUp className="size-3.5" />) : <ArrowUpDown className="size-3.5 opacity-40" />}
                        </button>
                      ) : <span className="normal-case tracking-normal text-[13px]">{c.header}</span>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className={cn(fetching && !loading && 'opacity-70 transition-opacity')}>
              {loading && Array.from({ length: Math.min(state.pageSize, 8) }).map((_, i) => (
                <tr key={i} className="border-b last:border-0">
                  {selectable && <td className={pad}><Skeleton className="size-4" /></td>}
                  {visible.map((c) => <td key={c.id} className={pad}><Skeleton className={cn('h-4', c.align === 'right' ? 'ml-auto w-16' : 'w-3/4')} /></td>)}
                </tr>
              ))}
              {!loading && error != null && (
                <tr><td colSpan={visible.length + (selectable ? 1 : 0)} className="px-3 py-12 text-center text-sm text-destructive">{errMsg(error)}</td></tr>
              )}
              {!loading && !error && data.length === 0 && (
                <tr><td colSpan={visible.length + (selectable ? 1 : 0)} className="px-3 py-14">
                  {empty ?? <EmptyState title={t(state.q || state.activeFilters ? C.noMatch : C.nothingYet)} description={state.q || state.activeFilters ? t(C.tryOtherFilter) : undefined} />}
                </td></tr>
              )}
              {!loading && data.map((r) => {
                const id = getRowId(r);
                const sel = selected.has(id);
                return (
                  <tr key={id} onClick={onRowClick ? () => onRowClick(r) : undefined} data-selected={sel || undefined}
                    className={cn('border-b transition-colors last:border-0 hover:bg-muted/40 data-[selected]:bg-primary/5', onRowClick && 'cursor-pointer', rowClassName?.(r))}>
                    {selectable && (
                      <td className={pad} onClick={(e) => e.stopPropagation()}>
                        <Checkbox aria-label={t(C.select)} checked={sel} onCheckedChange={(v) => setSelected((s) => { const n = new Map(s); if (v) n.set(id, r); else n.delete(id); return n; })} />
                      </td>
                    )}
                    {visible.map((c) => (
                      <td key={c.id} className={cn(pad, 'align-middle', c.align === 'right' && 'num text-right', c.align === 'center' && 'text-center', c.className)}>{c.cell(r)}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
            {footer}
          </table>
        </div>
      </div>

      {total != null && total > 0 && <Pagination state={state} total={total} />}
    </div>
  );
}

export function Pagination({ state, total }: { state: ListState; total: number }) {
  const pages = Math.max(1, Math.ceil(total / state.pageSize));
  const from = (state.page - 1) * state.pageSize + 1;
  const to = Math.min(total, state.page * state.pageSize);
  // ভুল পাতায় থাকলে (যেমন মুছে ফেলার পর) শেষ পাতায় যাও
  useEffect(() => { if (state.page > pages) state.setPage(pages); }, [state.page, pages]); // eslint-disable-line react-hooks/exhaustive-deps

  const nums: (number | '…')[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - state.page) <= 1) nums.push(p);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
      <div className="flex items-center gap-2">
        <span className="num">{t(C.ofTotal(from, to, total.toLocaleString('en-IN')))}</span>
        <Select size="sm" value={String(state.pageSize)} onChange={(v) => state.setPageSize(Number(v))} className="w-28"
          options={[10, 25, 50, 100].map((n) => ({ value: String(n), label: t(C.perPage(n)) }))} />
      </div>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" disabled={state.page <= 1} onClick={() => state.setPage(1)} aria-label={t(C.firstPage)}><ChevronsLeft /></Button>
          <Button variant="outline" size="icon-sm" disabled={state.page <= 1} onClick={() => state.setPage(state.page - 1)} aria-label={t(C.prevPage)}><ChevronLeft /></Button>
          <div className="hidden items-center gap-1 sm:flex">
            {nums.map((p, i) => p === '…' ? <span key={`e${i}`} className="px-1">…</span> : (
              <Button key={p} variant={p === state.page ? 'default' : 'ghost'} size="icon-sm" className="num" onClick={() => state.setPage(p)}>{p}</Button>
            ))}
          </div>
          <Button variant="outline" size="icon-sm" disabled={state.page >= pages} onClick={() => state.setPage(state.page + 1)} aria-label={t(C.nextPage)}><ChevronRight /></Button>
          <Button variant="outline" size="icon-sm" disabled={state.page >= pages} onClick={() => state.setPage(pages)} aria-label={t(C.lastPage)}><ChevronsRight /></Button>
        </div>
      )}
    </div>
  );
}

export function EmptyState({ title, description, action, icon }: { title: ReactNode; description?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 text-center">
      <div className="mb-1 flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">{icon ?? <Inbox className="size-5" />}</div>
      <p className="font-medium">{title}</p>
      {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** সব পাতা একে একে এনে export-এর জন্য জোড়া লাগায় (সর্বোচ্চ ১০,০০০ সারি) */
export async function fetchAllPages<T>(url: string, params: Record<string, unknown>) {
  const out: T[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await get<Page<T>>(url, { ...params, page, pageSize: 500 });
    out.push(...r.rows);
    if (out.length >= r.total || r.rows.length === 0) break;
  }
  return out;
}

export const Spinner = ({ className }: { className?: string }) => <Loader2 className={cn('size-4 animate-spin text-muted-foreground', className)} />;
