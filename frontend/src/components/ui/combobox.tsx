import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Command } from 'cmdk';
import { Check, ChevronsUpDown, Loader2, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { inputBase } from './core';
import { Popover, PopoverContent, PopoverTrigger, type Option } from './overlay';
import { t } from '@/i18n';
import { C } from '@/i18n/common';

export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

const listCls = 'max-h-72 overflow-y-auto p-1';
const itemCls = 'relative flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[selected=true]:bg-accent data-[disabled=true]:opacity-50';

/** খোঁজা যায় এমন select — অনেক option থাকলে (supplier, category…) */
export function Combobox({ value, onChange, options, placeholder: ph, searchPlaceholder: sph, empty: emp, className, invalid, disabled, id, clearable, footer }: {
  value: string | null | undefined; onChange: (v: string) => void; options: Option[]; placeholder?: string; searchPlaceholder?: string;
  empty?: ReactNode; className?: string; invalid?: boolean; disabled?: boolean; id?: string; clearable?: boolean; footer?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const placeholder = ph ?? t(C.select), searchPlaceholder = sph ?? t(C.search), empty = emp ?? t(C.nothingFound);
  const selected = options.find((o) => o.value === String(value ?? ''));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <button type="button" id={id} role="combobox" aria-expanded={open} aria-invalid={invalid || undefined}
          className={cn(inputBase, 'group h-9 items-center justify-between gap-2 text-left', !selected && 'text-muted-foreground/70', className)}>
          <span className="truncate">{selected ? selected.label : placeholder}</span>
          <span className="flex items-center gap-1">
            {clearable && selected && !disabled && (
              <X className="size-3.5 opacity-50 hover:opacity-100" onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onChange(''); }} />
            )}
            <ChevronsUpDown className="size-4 opacity-50" />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-56 p-0">
        <Command filter={(v, s) => (v.toLowerCase().includes(s.toLowerCase()) ? 1 : 0)}>
          <div className="flex items-center gap-2 border-b px-3">
            <Search className="size-4 opacity-50" />
            <Command.Input placeholder={searchPlaceholder} className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
          </div>
          <Command.List className={listCls}>
            <Command.Empty className="py-6 text-center text-sm text-muted-foreground">{empty}</Command.Empty>
            {options.map((o) => (
              <Command.Item key={o.value} value={`${typeof o.label === 'string' ? o.label : ''} ${o.value} ${typeof o.hint === 'string' ? o.hint : ''}`}
                disabled={o.disabled} onSelect={() => { onChange(o.value); setOpen(false); }} className={itemCls}>
                <Check className={cn('size-4 text-primary', o.value === String(value ?? '') ? 'opacity-100' : 'opacity-0')} />
                <span className="truncate">{o.label}</span>
                {o.hint && <span className="ml-auto pl-2 text-xs text-muted-foreground">{o.hint}</span>}
              </Command.Item>
            ))}
          </Command.List>
          {footer && <div className="border-t p-1">{footer}</div>}
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Server থেকে খুঁজে আনা option (পণ্য খোঁজা ইত্যাদি)।
 * শুধু এখনকার লেখার ফলাফল দেখায় — আগের খোঁজার পুরনো ফল ভুল করে বাছাই হয় না।
 * Enter: ফল এখনো না এলে অপেক্ষা করে; exact মিল (barcode/SKU) বা একটাই ফল হলে নিজে যোগ করে — barcode scanner-এর জন্য।
 */
export function AsyncSearch<T>({ search, onPick, renderItem, getKey, placeholder: ph, className, autoFocus, invalid, minChars = 0, onEnterExact, isExact }: {
  search: (q: string) => Promise<T[]>; onPick: (item: T) => void; renderItem: (item: T) => ReactNode; getKey: (item: T) => string | number;
  placeholder?: string; className?: string; autoFocus?: boolean; invalid?: boolean; minChars?: number;
  onEnterExact?: boolean;
  /** Enter-এ সরাসরি যোগ করার মত exact মিল কিনা (যেমন barcode == লেখা) */
  isExact?: (item: T, q: string) => boolean;
}) {
  const placeholder = ph ?? t(C.search);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ q: string; items: T[] }>({ q: '\u0000', items: [] });
  const dq = useDebounced(q, 200);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const enterPending = useRef(false);
  const reopen = () => { clearTimeout(closeTimer.current); setOpen(true); };
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const cur = q.trim();
  const fresh = result.q === cur;
  const items = fresh ? result.items : [];
  const loading = open && cur.length >= minChars && !fresh;

  useEffect(() => {
    const term = dq.trim();
    if (!open || term.length < minChars) return;
    let alive = true;
    search(term).then((r) => { if (alive) setResult({ q: term, items: r }); }).catch(() => alive && setResult({ q: term, items: [] }));
    return () => { alive = false; };
  }, [dq, open, search, minChars]);

  const pick = (it: T) => { enterPending.current = false; onPick(it); setQ(''); };
  const enterTarget = (list: T[], term: string) => (isExact ? list.find((x) => isExact(x, term)) : undefined) ?? (list.length === 1 ? list[0] : undefined);

  // Enter আগে চাপা হয়েছিল, এখন ফল এল
  useEffect(() => {
    if (!enterPending.current || !fresh || !cur) return;
    enterPending.current = false;
    const t = enterTarget(result.items, cur);
    if (t) pick(t);
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Command shouldFilter={false} className={cn('relative', className)} onKeyDown={(e) => {
      if (e.key === 'Escape') setOpen(false);
      if (e.key === 'Enter' && onEnterExact && cur) {
        if (!fresh) { e.preventDefault(); enterPending.current = true; return; }
        const t = enterTarget(items, cur);
        // exact মিল থাকলে সেটা; নইলে cmdk-এর বাছাই করা সারি নিজের মত কাজ করবে
        if (t && (isExact?.(t, cur) || items.length === 1)) { e.preventDefault(); pick(t); }
      }
    }}>
      <div className={cn(inputBase, 'h-9 items-center gap-2', invalid && 'border-destructive')}>
        {loading ? <Loader2 className="size-4 animate-spin opacity-50" /> : <Search className="size-4 opacity-50" />}
        <Command.Input value={q} onValueChange={(v) => { setQ(v); reopen(); enterPending.current = false; }} onFocus={reopen}
          onBlur={() => { closeTimer.current = setTimeout(() => setOpen(false), 150); }} autoFocus={autoFocus} placeholder={placeholder}
          className="h-full w-full bg-transparent outline-none placeholder:text-muted-foreground/70" />
      </div>
      {open && fresh && (items.length > 0 || cur) && (
        <Command.List className={cn(listCls, 'absolute left-0 right-0 top-full z-50 mt-1 rounded-lg border bg-popover shadow-lg animate-in')}>
          <Command.Empty className="py-6 text-center text-sm text-muted-foreground">{t(C.nothingFound)}</Command.Empty>
          {items.map((it) => (
            <Command.Item key={getKey(it)} value={String(getKey(it))} onSelect={() => pick(it)} className={itemCls}>{renderItem(it)}</Command.Item>
          ))}
        </Command.List>
      )}
    </Command>
  );
}
