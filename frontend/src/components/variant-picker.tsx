import { useCallback } from 'react';
import { get } from '@/lib/api';
import type { VariantHit } from '@/lib/types';
import { money, qty } from '@/lib/utils';
import { AsyncSearch } from './ui/combobox';
import { t } from '@/i18n';
import { C } from '@/i18n/common';

/** নাম, SKU বা barcode দিয়ে পণ্যের size/variant খোঁজা। Barcode scan করে Enter দিলে সাথে সাথে যোগ হয়। */
export function VariantPicker({ onPick, warehouseId, placeholder, showCost, autoFocus, invalid }: {
  onPick: (v: VariantHit) => void; warehouseId?: string | number; placeholder?: string; showCost?: boolean; autoFocus?: boolean; invalid?: boolean;
}) {
  const search = useCallback((q: string) => get<VariantHit[]>('/products/variants/search', { q, warehouseId, limit: 20 }), [warehouseId]);
  return (
    <AsyncSearch<VariantHit>
      search={search} onPick={onPick} getKey={(v) => v.id} placeholder={placeholder ?? t(C.variantSearch)} autoFocus={autoFocus} invalid={invalid} onEnterExact
      isExact={(v, q) => v.barcode === q || v.sku.toLowerCase() === q.toLowerCase()}
      renderItem={(v) => (
        <div className="flex w-full items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{v.productName}{v.variantName && <span className="text-muted-foreground"> — {v.variantName}</span>}</div>
            <div className="num text-xs text-muted-foreground">{v.sku}{v.barcode ? ` · ${v.barcode}` : ''}</div>
          </div>
          <div className="num shrink-0 text-right text-xs">
            <div className={v.available <= 0 ? 'text-destructive' : 'text-muted-foreground'}>stock {qty(v.available)}{v.unit ? ` ${v.unit}` : ''}</div>
            <div className="text-muted-foreground">{showCost && v.avgCost != null ? t(C.costX(money(v.avgCost))) : money(v.sellPrice)}</div>
          </div>
        </div>
      )}
    />
  );
}
