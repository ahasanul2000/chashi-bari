import { useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { apiError } from '@/lib/api';
import type { VariantHit } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Button } from './ui/core';
import { EmptyState } from './data-table';
import { toast } from 'sonner';
import { t } from '@/i18n';
import { C } from '@/i18n/common';

/** কেনা, transfer, stock ঠিক করা — সব কাগজের পণ্যের সারি */
export interface Line {
  key: string; variantId: number; productName: string; variantName: string; sku: string; unit: string | null;
  onHand: number; avgCost?: number; sellPrice: number;
  quantity: string; price: string;
}
export type LineErrors = Record<string, Partial<Record<'quantity' | 'price', string>>>;

export function lineFromHit(v: VariantHit, price = ''): Line {
  return {
    key: `${v.id}-${Date.now()}`, variantId: v.id, productName: v.productName, variantName: v.variantName, sku: v.sku, unit: v.unit,
    onHand: v.onHand, avgCost: v.avgCost, sellPrice: v.sellPrice, quantity: '', price,
  };
}

export function useLines() {
  const [lines, setLines] = useState<Line[]>([]);
  const [errors, setErrors] = useState<LineErrors>({});
  /** একই পণ্য আবার দিলে নতুন সারি না করে পরিমাণে ফোকাস */
  const add = (l: Line) => {
    const existing = lines.find((x) => x.variantId === l.variantId);
    if (existing) {
      toast.info(t(C.alreadyAdded(l.productName)));
      setTimeout(() => document.getElementById(`qty-${existing.key}`)?.focus(), 30);
      return;
    }
    setLines((ls) => [...ls, l]);
    setTimeout(() => document.getElementById(`qty-${l.key}`)?.focus(), 30);
  };
  const update = (key: string, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    setErrors((e) => { if (!e[key]) return e; const n = { ...e }; const le = { ...n[key] }; for (const k of Object.keys(patch)) delete le[k as 'quantity']; n[key] = le; return n; });
  };
  const remove = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));
  /** server-এর `items.2.quantity` ধরনের ভুল ঠিক সারিতে বসায়; না মিললে false */
  const applyServer = (e: unknown, arrayName: string) => {
    const err = apiError(e);
    let placed = false;
    const next: LineErrors = {};
    for (const i of err.issues ?? (err.field ? [{ field: err.field, message: err.message }] : [])) {
      const m = new RegExp(`^${arrayName}\\.(\\d+)\\.(\\w+)$`).exec(i.field);
      if (!m) continue;
      const line = lines[Number(m[1])];
      if (!line) continue;
      const f = m[2] === 'quantity' ? 'quantity' : 'price';
      next[line.key] = { ...next[line.key], [f]: i.message };
      placed = true;
    }
    setErrors(next);
    return placed;
  };
  return { lines, setLines, errors, setErrors, add, update, remove, applyServer };
}

/** পণ্যের সারির টেবিল — কলামগুলো পাতা ঠিক করে */
export function LinesTable({ lines, columns, onRemove, empty, footer }: {
  lines: Line[];
  columns: { header: ReactNode; className?: string; align?: 'right' | 'center'; cell: (l: Line, i: number) => ReactNode }[];
  onRemove: (key: string) => void; empty?: ReactNode; footer?: ReactNode;
}) {
  if (!lines.length) return <div className="rounded-lg border border-dashed py-10">{empty ?? <EmptyState title={t(C.noLinesTitle)} description={t(C.noLinesHint)} />}</div>;
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[40rem] text-sm">
        <thead className="bg-muted/60 text-[13px] text-muted-foreground">
          <tr>
            <th className="w-8 px-3 py-2 text-left font-medium">#</th>
            <th className="px-2 py-2 text-left font-medium">{t(C.product)}</th>
            {columns.map((c, i) => <th key={i} className={cn('px-2 py-2 font-medium', c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : 'text-left', c.className)}>{c.header}</th>)}
            <th className="w-10" />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.key} className="border-t align-top">
              <td className="num px-3 py-3 text-muted-foreground">{i + 1}</td>
              <td className="px-2 py-2.5">
                <div className="font-medium leading-snug">{l.productName}{l.variantName && <span className="text-muted-foreground"> — {l.variantName}</span>}</div>
                <div className="num text-xs text-muted-foreground">{l.sku}</div>
              </td>
              {columns.map((c, k) => <td key={k} className={cn('px-2 py-2', c.align === 'right' && 'num text-right', c.align === 'center' && 'text-center', c.className)}>{c.cell(l, i)}</td>)}
              <td className="py-2 pr-2"><Button type="button" variant="ghost" size="icon-sm" onClick={() => onRemove(l.key)} aria-label={t(C.remove)}><Trash2 className="text-muted-foreground" /></Button></td>
            </tr>
          ))}
        </tbody>
        {footer}
      </table>
    </div>
  );
}

export const LineError = ({ msg }: { msg?: string }) => (msg ? <p className="mt-1 text-left text-xs text-destructive">{msg}</p> : null);
