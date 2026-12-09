import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn, money } from '@/lib/utils';

/**
 * ছোট SVG chart — কোনো library ছাড়া।
 * রং: series ১ = primary সবুজ, series ২ = নীল (light #257de0 / dark #338ced) — দুই mode-এ রং-অন্ধ পরীক্ষায় পাস।
 * Grid/axis = border রং, লেখা = muted-foreground; লেখা কখনো series রঙে নয়।
 */
export const SERIES = [
  { fill: 'fill-primary', stroke: 'stroke-primary', bg: 'bg-primary' },
  { fill: 'fill-[#257de0] dark:fill-[#338ced]', stroke: 'stroke-[#257de0] dark:stroke-[#338ced]', bg: 'bg-[#257de0] dark:bg-[#338ced]' },
];

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
const axisFmt = (n: number) => (Math.abs(n) >= 10000 ? compact.format(n) : n.toLocaleString('en-IN'));

/** পরিষ্কার ধাপ: 0, 2K, 4K… */
function niceTicks(min: number, max: number, count = 4) {
  if (max === min) max = min + 1;
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(x, 70), width - 70);
  return (
    <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border bg-popover px-3 py-2 text-xs shadow-lg" style={{ left, top: y - 8 }}>
      {children}
    </div>
  );
}
export function TipRow({ series, label, value }: { series?: number; label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      {series != null && <span className={cn('h-0.5 w-3 rounded-full', SERIES[series].bg)} />}
      <span className="num font-semibold text-foreground">{value}</span>
      <span className="text-muted-foreground">{label}</span>
    </div>
  );
}

export function Legend({ items }: { items: { label: ReactNode; series: number }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i, k) => <span key={k} className="inline-flex items-center gap-1.5"><span className={cn('size-2.5 rounded-[3px]', SERIES[i.series].bg)} />{i.label}</span>)}
    </div>
  );
}

const PAD = { l: 48, r: 12, t: 12, b: 26 };

/** একটা series-এর সময়ের রেখা (area) — crosshair + tooltip */
export function AreaTrend({ points, height = 200, tooltip, ariaLabel }: {
  points: { label: string; value: number }[]; height?: number; tooltip: (i: number) => ReactNode; ariaLabel: string;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = points.length;
  const max = Math.max(0, ...points.map((p) => p.value));
  const ticks = niceTicks(0, max || 1, 3);
  const top = ticks[ticks.length - 1];
  const iw = Math.max(0, w - PAD.l - PAD.r), ih = height - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => PAD.t + ih - (v / top) * ih;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join('');
  const area = n ? `${line}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z` : '';
  const pick = (cx: number) => setHover(Math.max(0, Math.min(n - 1, Math.round(((cx - PAD.l) / (iw || 1)) * (n - 1)))));
  const labelIdx = n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : points.map((_, i) => i);

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={ariaLabel} tabIndex={0} className="block overflow-visible outline-none focus-visible:ring-2 focus-visible:ring-ring/40 rounded"
          onPointerMove={(e) => pick(e.clientX - e.currentTarget.getBoundingClientRect().left)} onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(n - 1)} onBlur={() => setHover(null)}
          onKeyDown={(e) => { if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? n) - 1)); if (e.key === 'ArrowRight') setHover((h) => Math.min(n - 1, (h ?? -1) + 1)); }}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={w - PAD.r} y1={y(v)} y2={y(v)} className="stroke-border" strokeWidth={1} />
              <text x={PAD.l - 8} y={y(v)} dy="0.32em" textAnchor="end" className="num fill-muted-foreground text-[11px]">{axisFmt(v)}</text>
            </g>
          ))}
          <path d={area} className="fill-primary" fillOpacity={0.1} />
          <path d={line} className="stroke-primary" fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {labelIdx.map((i) => (
            <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="num fill-muted-foreground text-[11px]">{points[i].label}</text>
          ))}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + ih} className="stroke-muted-foreground/50" strokeWidth={1} />}
          {n > 0 && (() => { const i = hover ?? n - 1; return <circle cx={x(i)} cy={y(points[i].value)} r={4.5} className="fill-primary stroke-card" strokeWidth={2} />; })()}
        </svg>
      )}
      {hover != null && w > 0 && <Tooltip x={x(hover)} y={y(points[hover].value)} width={w}>{tooltip(hover)}</Tooltip>}
    </div>
  );
}

/** একটা bar: baseline-এ চৌকো, মাথায় 4px গোল */
function barPath(x: number, base: number, end: number, w: number) {
  const h = Math.abs(end - base); if (h < 0.5) return '';
  const r = Math.min(4, h, w / 2);
  if (end < base) return `M${x},${base}V${end + r}Q${x},${end} ${x + r},${end}H${x + w - r}Q${x + w},${end} ${x + w},${end + r}V${base}Z`;
  return `M${x},${base}V${end - r}Q${x},${end} ${x + r},${end}H${x + w - r}Q${x + w},${end} ${x + w},${end - r}V${base}Z`;
}

/** পাশাপাশি column (এক axis), মাইনাস নিচে — প্রতি সময়ে hover */
export function GroupedColumns({ rows, series, height = 240, ariaLabel, format = money }: {
  rows: { label: string; values: number[] }[]; series: { label: string }[]; height?: number; ariaLabel: string; format?: (n: number) => string;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const all = rows.flatMap((r) => r.values);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all, 1), 4);
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const iw = Math.max(0, w - PAD.l - PAD.r), ih = height - PAD.t - PAD.b;
  const band = rows.length ? iw / rows.length : 0;
  const bw = Math.max(2, Math.min(24, (band * 0.7) / series.length - 2));
  const y = (v: number) => PAD.t + ih - ((v - lo) / (hi - lo)) * ih;
  const every = Math.max(1, Math.ceil(rows.length / Math.max(1, Math.floor(iw / 64))));
  useEffect(() => { if (hover != null && hover >= rows.length) setHover(null); }, [rows.length, hover]);

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={ariaLabel} tabIndex={0} className="block overflow-visible rounded outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          onPointerLeave={() => setHover(null)} onFocus={() => setHover(rows.length - 1)} onBlur={() => setHover(null)}
          onKeyDown={(e) => { if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? rows.length) - 1)); if (e.key === 'ArrowRight') setHover((h) => Math.min(rows.length - 1, (h ?? -1) + 1)); }}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={w - PAD.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'stroke-muted-foreground/40' : 'stroke-border'} strokeWidth={1} />
              <text x={PAD.l - 8} y={y(v)} dy="0.32em" textAnchor="end" className="num fill-muted-foreground text-[11px]">{axisFmt(v)}</text>
            </g>
          ))}
          {rows.map((r, i) => {
            const gx = PAD.l + i * band;
            const groupW = series.length * bw + (series.length - 1) * 2;
            return (
              <g key={i} onPointerEnter={() => setHover(i)}>
                <rect x={gx} y={PAD.t} width={band} height={ih} className={hover === i ? 'fill-muted' : 'fill-transparent'} />
                {r.values.map((v, s) => (
                  <path key={s} d={barPath(gx + (band - groupW) / 2 + s * (bw + 2), y(0), y(v), bw)} className={SERIES[s].fill} />
                ))}
                {i % every === 0 && <text x={gx + band / 2} y={height - 6} textAnchor="middle" className="num fill-muted-foreground text-[11px]">{r.label}</text>}
              </g>
            );
          })}
        </svg>
      )}
      {hover != null && rows[hover] && w > 0 && (
        <Tooltip x={PAD.l + (hover + 0.5) * band} y={y(Math.max(0, ...rows[hover].values))} width={w}>
          <div className="mb-1 font-medium">{rows[hover].label}</div>
          {series.map((s, k) => <TipRow key={k} series={k} label={s.label} value={format(rows[hover].values[k])} />)}
        </Tooltip>
      )}
    </div>
  );
}

/** আনুভূমিক bar-এর তালিকা — নাম, bar, মান */
export function BarList({ items, format = money, empty }: { items: { label: ReactNode; value: number; hint?: ReactNode }[]; format?: (n: number) => string; empty?: ReactNode }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  if (!items.length) return <>{empty}</>;
  return (
    <ul className="space-y-3">
      {items.map((i, k) => (
        <li key={k} className="text-sm">
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">{i.label}{i.hint && <span className="ml-2 text-xs text-muted-foreground">{i.hint}</span>}</span>
            <span className="num shrink-0 font-medium">{format(i.value)}</span>
          </div>
          <div className="h-2 w-full">
            <div className="h-2 rounded-r-[4px] bg-primary" style={{ width: max > 0 ? `${Math.max(1, (i.value / max) * 100)}%` : 0 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** হার (০–১০০%) — ভাল/খারাপ অনুযায়ী রং, ট্র্যাক একই রঙের হালকা ধাপ */
export function RateMeter({ value, goodHigh = false, className }: { value: number; goodHigh?: boolean; className?: string }) {
  const v = Math.max(0, Math.min(100, value || 0));
  const bad = goodHigh ? 100 - v : v;
  const tone = bad >= 30 ? ['bg-red-500', 'bg-red-100 dark:bg-red-950'] : bad >= 15 ? ['bg-amber-500', 'bg-amber-100 dark:bg-amber-950'] : ['bg-primary', 'bg-primary/15'];
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div className={cn('h-2 w-20 overflow-hidden rounded-full', tone[1])} role="meter" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn('h-full rounded-full', tone[0])} style={{ width: `${v}%` }} />
      </div>
      <span className="num w-12 text-right text-sm">{Math.round(v * 10) / 10}%</span>
    </div>
  );
}
