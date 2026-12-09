import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { getLang, t } from '@/i18n';
import { DP } from '@/i18n/common';
import { cn, today } from '@/lib/utils';
import { inputBase } from './core';
import { Popover, PopoverContent, PopoverTrigger } from './overlay';

/* সব তারিখ "YYYY-MM-DD" string — timezone-এর ঝামেলা নেই */
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`; // m: 0-11
const parts = (s: string) => { const [y, m, d] = s.split('-').map(Number); return { y, m: m - 1, d }; };
const isYmd = (s?: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const utc = (s: string) => { const { y, m, d } = parts(s); return new Date(Date.UTC(y, m, d)); };
export const addDays = (s: string, n: number) => { const x = utc(s); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
export const addMonths = (s: string, n: number) => {
  const { y, m, d } = parts(s); const t0 = new Date(Date.UTC(y, m + n, 1));
  return ymd(t0.getUTCFullYear(), t0.getUTCMonth(), Math.min(d, daysIn(t0.getUTCFullYear(), t0.getUTCMonth())));
};
const weekday = (s: string) => utc(s).getUTCDay(); // 0 = রবি

/* ভাষা অনুযায়ী নাম ও সংখ্যা */
const MONTHS = {
  bn: ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
const DAYS = { bn: ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'], en: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] };
const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
/** বাংলা মোডে ইংরেজি সংখ্যা → বাংলা সংখ্যা */
export const num = (v: number | string) => (getLang() === 'bn' ? String(v).replace(/\d/g, (c) => BN_DIGITS[+c]) : String(v));
const monthName = (m: number, short = false) => {
  const n = MONTHS[getLang()][m];
  return short && getLang() === 'en' ? n.slice(0, 3) : n;
};
/** "2026-12-09" → "৯ ডিসেম্বর ২০২৬" / "9 Dec 2026" */
export const fmtDate = (s?: string | null, withYear = true) => {
  if (!isYmd(s)) return '';
  const { y, m, d } = parts(s);
  return `${num(d)} ${monthName(m, true)}${withYear ? ' ' + num(y) : ''}`;
};
export const fmtRange = (from?: string, to?: string) => {
  if (isYmd(from) && isYmd(to)) {
    if (from === to) return fmtDate(from);
    const sameYear = from.slice(0, 4) === to.slice(0, 4);
    return `${fmtDate(from, !sameYear)} – ${fmtDate(to)}`;
  }
  if (isYmd(from)) return `${fmtDate(from)} –`;
  if (isYmd(to)) return `– ${fmtDate(to)}`;
  return '';
};

/* ───────── Calendar ───────── */
type CalProps = {
  value?: string;                       // single
  range?: { from?: string; to?: string }; // range
  onPick: (d: string) => void;
  min?: string; max?: string;
  autoFocus?: boolean;
};

function Calendar({ value, range, onPick, min, max, autoFocus }: CalProps) {
  const anchor = value || range?.to || range?.from || (max && max < today() ? max : today());
  const [focus, setFocus] = useState(anchor);
  const [view, setView] = useState<'days' | 'months'>('days');
  const [hover, setHover] = useState<string>();
  const [yearView, setYearView] = useState(parts(anchor).y);
  const grid = useRef<HTMLDivElement>(null);
  const { y, m } = parts(focus);
  const td = today();

  const cells = useMemo(() => {
    const first = ymd(y, m, 1);
    const start = addDays(first, -weekday(first));
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [y, m]);
  const rows = cells.slice(35).every((c) => parts(c).m !== m) ? cells.slice(0, 35) : cells;

  const disabled = (d: string) => (!!min && d < min) || (!!max && d > max);
  const clampFocus = (d: string) => (min && d < min ? min : max && d > max ? max : d);

  // keyboard-এ focus বদলালে সেই ঘরে focus নাও
  const kbd = useRef(!!autoFocus);
  useEffect(() => {
    if (!kbd.current || view !== 'days') return;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
  }, [focus, view]);

  const onKey = (e: KeyboardEvent) => {
    const map: Record<string, () => string> = {
      ArrowLeft: () => addDays(focus, -1), ArrowRight: () => addDays(focus, 1),
      ArrowUp: () => addDays(focus, -7), ArrowDown: () => addDays(focus, 7),
      PageUp: () => addMonths(focus, e.shiftKey ? -12 : -1), PageDown: () => addMonths(focus, e.shiftKey ? 12 : 1),
      Home: () => addDays(focus, -weekday(focus)), End: () => addDays(focus, 6 - weekday(focus)),
    };
    const f = map[e.key];
    if (f) { e.preventDefault(); kbd.current = true; setFocus(clampFocus(f())); setHover(undefined); }
  };

  // range-এ: শুরু বাছা হয়েছে, শেষ বাকি → hover পর্যন্ত আভাস
  const picking = !!range?.from && !range?.to;
  const lo = range?.from, hi = picking ? (hover && hover >= range!.from! ? hover : undefined) : range?.to;

  const navBtn = 'grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30 disabled:pointer-events-none';

  if (view === 'months') {
    return (
      <div className="w-[17.5rem]">
        <div className="mb-2 flex items-center justify-between">
          <button type="button" className={navBtn} onClick={() => setYearView(yearView - 1)} aria-label={t(DP.prevYear)}><ChevronLeft className="size-4" /></button>
          <div className="num text-sm font-semibold">{num(yearView)}</div>
          <button type="button" className={navBtn} onClick={() => setYearView(yearView + 1)} aria-label={t(DP.nextYear)}><ChevronRight className="size-4" /></button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {MONTHS[getLang()].map((_, i) => {
            const cur = yearView === y && i === m;
            const off = (!!max && ymd(yearView, i, 1) > max) || (!!min && ymd(yearView, i, daysIn(yearView, i)) < min);
            return (
              <button key={i} type="button" disabled={off}
                onClick={() => { setFocus(clampFocus(ymd(yearView, i, Math.min(parts(focus).d, daysIn(yearView, i))))); setView('days'); }}
                className={cn('h-10 rounded-md text-sm transition-colors hover:bg-accent disabled:opacity-30 disabled:pointer-events-none',
                  cur && 'bg-primary text-primary-foreground hover:bg-primary/90')}>
                {monthName(i, true)}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="w-[17.5rem]" onKeyDown={onKey}>
      <div className="mb-2 flex items-center justify-between">
        <button type="button" className={navBtn} onClick={() => setFocus(clampFocus(addMonths(focus, -1)))} aria-label={t(DP.prevMonth)}
          disabled={!!min && ymd(y, m, 1) <= min}><ChevronLeft className="size-4" /></button>
        <button type="button" onClick={() => { setYearView(y); setView('months'); }} title={t(DP.chooseMonth)}
          className="rounded-md px-2.5 py-1 text-sm font-semibold hover:bg-accent">
          {monthName(m)} <span className="num">{num(y)}</span>
        </button>
        <button type="button" className={navBtn} onClick={() => setFocus(clampFocus(addMonths(focus, 1)))} aria-label={t(DP.nextMonth)}
          disabled={!!max && ymd(y, m, daysIn(y, m)) >= max}><ChevronRight className="size-4" /></button>
      </div>
      <div className="grid grid-cols-7 text-center text-[11px] font-medium text-muted-foreground">
        {DAYS[getLang()].map((d, i) => <div key={i} className={cn('pb-1.5', i === 5 && 'text-destructive/70')}>{d}</div>)}
      </div>
      <div ref={grid} role="grid" className="grid grid-cols-7 gap-y-0.5" onMouseLeave={() => setHover(undefined)}>
        {rows.map((d) => {
          const out = parts(d).m !== m;
          const off = disabled(d);
          const sel = d === value || d === range?.from || d === range?.to;
          const inRange = !!lo && !!hi && d > lo && d < hi;
          const isLo = !!lo && !!hi && d === lo && lo !== hi;
          const isHi = !!lo && !!hi && d === hi && lo !== hi;
          return (
            <div key={d} className={cn('relative', inRange && 'bg-primary/10', isLo && 'rounded-l-md bg-primary/10', isHi && 'rounded-r-md bg-primary/10')}>
              <button type="button" data-day={d} disabled={off} tabIndex={d === focus ? 0 : -1}
                aria-selected={sel || undefined} aria-current={d === td ? 'date' : undefined}
                onClick={() => { setFocus(d); onPick(d); }}
                onMouseEnter={() => picking && setHover(d)}
                onFocus={() => picking && setHover(d)}
                className={cn('num mx-auto grid size-9 place-items-center rounded-md text-sm outline-none transition-colors',
                  'hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-25',
                  out && 'text-muted-foreground/50',
                  weekday(d) === 5 && !out && !sel && 'text-destructive/80',
                  d === td && !sel && 'font-semibold ring-1 ring-primary/40',
                  sel && 'bg-primary font-semibold text-primary-foreground hover:bg-primary/90')}>
                {num(parts(d).d)}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const triggerCls = (invalid?: boolean) => cn(inputBase, 'h-9 items-center gap-2 py-1 text-left data-[state=open]:border-ring data-[state=open]:ring-[3px] data-[state=open]:ring-ring/25', invalid && 'border-destructive');

function ClearX({ onClear }: { onClear: () => void }) {
  return (
    <span role="button" tabIndex={-1} aria-label={t(DP.clear)}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onClear(); }}
      className="-mr-1 grid size-5 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground">
      <X className="size-3.5" />
    </span>
  );
}

/* ───────── এক তারিখ ───────── */
export function DatePicker({ value, onChange, min, max, placeholder, clearable, disabled, invalid, id, className, onBlur, ...aria }: {
  value?: string | null; onChange: (v: string) => void; min?: string; max?: string; placeholder?: string; clearable?: boolean;
  disabled?: boolean; invalid?: boolean; id?: string; className?: string; onBlur?: () => void; 'aria-label'?: string;
}) {
  const [open, setOpen] = useState(false);
  const v = isYmd(value) ? value : undefined;
  const td = today();
  const todayOk = !(min && td < min) && !(max && td > max);
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) onBlur?.(); }}>
      <PopoverTrigger asChild disabled={disabled}>
        <button type="button" id={id} aria-invalid={invalid || undefined} aria-label={aria['aria-label']} className={cn(triggerCls(invalid), className)}>
          <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
          <span className={cn('flex-1 truncate', !v && 'text-muted-foreground/70')}>{v ? fmtDate(v) : placeholder ?? t(DP.pick)}</span>
          {clearable && v && !disabled && <ClearX onClear={() => onChange('')} />}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-3" onOpenAutoFocus={(e) => e.preventDefault()}>
        <Calendar value={v} min={min} max={max} autoFocus onPick={(d) => { onChange(d); setOpen(false); onBlur?.(); }} />
        <div className="mt-2 flex items-center justify-between border-t pt-2">
          <button type="button" disabled={!todayOk} onClick={() => { onChange(td); setOpen(false); onBlur?.(); }}
            className="rounded-md px-2 py-1 text-sm font-medium text-primary hover:bg-accent disabled:opacity-40">{t(DP.today)}</button>
          {clearable && v && (
            <button type="button" onClick={() => { onChange(''); setOpen(false); }} className="rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent">{t(DP.clear)}</button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/* ───────── তারিখের সীমা (filter) ───────── */
export function DateRangePicker({ from, to, onChange, max, className }: {
  from?: string; to?: string; onChange: (from: string, to: string) => void; max?: string; className?: string;
}) {
  const [open, setOpen] = useState(false);
  // খোলা অবস্থায় আধা-বাছাই (শুধু শুরু) এখানে থাকে, শেষ বাছলে তবেই filter বদলায়
  const [draft, setDraft] = useState<{ from?: string; to?: string }>({});
  const td = today();
  const f = isYmd(from) ? from : undefined, tt = isYmd(to) ? to : undefined;

  const presets: { label: string; from: string; to: string }[] = useMemo(() => {
    const { y, m } = parts(td);
    const lm = addMonths(ymd(y, m, 1), -1); const lp = parts(lm);
    return [
      { label: t(DP.today), from: td, to: td },
      { label: t(DP.yesterday), from: addDays(td, -1), to: addDays(td, -1) },
      { label: t(DP.last7), from: addDays(td, -6), to: td },
      { label: t(DP.last30), from: addDays(td, -29), to: td },
      { label: t(DP.thisMonth), from: ymd(y, m, 1), to: td },
      { label: t(DP.lastMonth), from: lm, to: ymd(lp.y, lp.m, daysIn(lp.y, lp.m)) },
      { label: t(DP.thisYear), from: ymd(y, 0, 1), to: td },
    ];
  }, [td]);

  const apply = (a: string, b: string) => { onChange(a, b); setOpen(false); };
  const pick = (d: string) => {
    if (!draft.from || draft.to) return setDraft({ from: d });
    if (d < draft.from) return setDraft({ from: d });
    apply(draft.from, d);
  };
  const label = fmtRange(f, tt);

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setDraft({ from: f, to: tt }); }}>
      <PopoverTrigger asChild>
        <button type="button" className={cn(triggerCls(), 'w-auto min-w-[11rem] max-w-[17rem]', className)}>
          <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
          <span className={cn('flex-1 truncate', !label && 'text-muted-foreground/70')}>{label || t(DP.anyDate)}</span>
          {label && <ClearX onClear={() => onChange('', '')} />}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto max-w-[calc(100vw-1rem)] p-0" collisionPadding={8} onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="flex flex-col sm:flex-row">
          <div className="flex gap-1 overflow-x-auto border-b p-2 max-sm:w-0 max-sm:min-w-full sm:w-36 sm:flex-col sm:border-r sm:border-b-0">
            {presets.map((p) => {
              const on = f === p.from && tt === p.to;
              return (
                <button key={p.label} type="button" onClick={() => apply(p.from, p.to)}
                  className={cn('whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-accent', on && 'bg-primary/10 font-medium text-primary')}>
                  {p.label}
                </button>
              );
            })}
            {(f || tt) && (
              <button type="button" onClick={() => apply('', '')} className="whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent sm:mt-auto">
                {t(DP.anyDate)}
              </button>
            )}
          </div>
          <div className="p-3">
            <Calendar range={draft} max={max} onPick={pick} />
            <div className="mt-2 h-5 text-center text-xs text-muted-foreground">
              {draft.from && !draft.to ? t(DP.pickEnd) : ''}
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
