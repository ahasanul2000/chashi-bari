import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errMsg, get } from './api';
import { useAuth } from './auth';
import type { Account, CourierOption, DeliveryZone, Lookup, OrderSettings, PermGroup, Warehouse } from './types';

/** Category, unit, payment method… — সব dynamic তালিকা */
export function useLookups(type: string, { includeInactive = false } = {}) {
  const q = useQuery({ queryKey: ['/lookups', type, includeInactive], queryFn: () => get<Lookup[]>('/lookups', { type, all: includeInactive ? 1 : undefined }), staleTime: 5 * 60_000 });
  const list = (q.data ?? []).filter((l) => includeInactive || l.active);
  return { ...q, list, options: list.map((l) => ({ value: String(l.id), label: l.label })) };
}

export function useWarehouses({ includeInactive = false, onlyMine = false } = {}) {
  const { me } = useAuth();
  const q = useQuery({ queryKey: ['/warehouses', includeInactive], queryFn: () => get<Warehouse[]>('/warehouses', { all: includeInactive ? 1 : undefined }), staleTime: 5 * 60_000 });
  let list = (q.data ?? []).filter((w) => includeInactive || w.active);
  if (onlyMine && me?.warehouseIds) list = list.filter((w) => me.warehouseIds!.includes(w.id));
  const def = list.find((w) => w.isDefault) ?? list[0];
  return { ...q, list, defaultId: def ? String(def.id) : '', options: list.map((w) => ({ value: String(w.id), label: w.name, hint: w.code })) };
}

export function usePermissionGroups() {
  return useQuery({ queryKey: ['/auth/permissions'], queryFn: () => get<PermGroup[]>('/auth/permissions'), staleTime: Infinity });
}

export function useSetting<T>(key: string) {
  return useQuery({ queryKey: ['/settings', key], queryFn: () => get<T>(`/settings/${key}`), staleTime: 10 * 60_000 });
}

/**
 * কাজ শেষে সংশ্লিষ্ট তালিকা আবার আনে আর বার্তা দেখায়।
 * invalidate: যেসব URL-এর query পুরনো হয়ে গেল (যেমন ['/products', '/stock'])
 */
export function useAction<TVars = void, TRes = unknown>(fn: (v: TVars) => Promise<TRes>, opts: {
  invalidate?: string[]; success?: string | ((r: TRes, v: TVars) => string); onSuccess?: (r: TRes, v: TVars) => void; silentError?: boolean;
} = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (r, v) => {
      await Promise.all((opts.invalidate ?? []).map((k) => qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(k) })));
      if (opts.success) toast.success(typeof opts.success === 'function' ? opts.success(r, v) : opts.success);
      opts.onSuccess?.(r, v);
    },
    onError: (e) => { if (!opts.silentError) toast.error(errMsg(e)); },
  });
}

export function useInvalidate() {
  const qc = useQueryClient();
  return (...keys: string[]) => Promise.all(keys.map((k) => qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(k) })));
}

/** টাকার account (Cash, bKash…)। balance শুধু accounts.view থাকলে আসে */
export function useAccounts({ includeInactive = false } = {}) {
  const q = useQuery({ queryKey: ['/accounts', includeInactive], queryFn: () => get<Account[]>('/accounts', { all: includeInactive ? 1 : undefined }), staleTime: 60_000 });
  const list = (q.data ?? []).filter((a) => includeInactive || a.active);
  const def = list.find((a) => a.isDefault) ?? list[0];
  return { ...q, list, defaultId: def ? String(def.id) : '', options: list.map((a) => ({ value: String(a.id), label: a.name, hint: a.number ?? undefined })) };
}

export function useZones({ includeInactive = false } = {}) {
  const q = useQuery({ queryKey: ['/delivery-zones', includeInactive], queryFn: () => get<DeliveryZone[]>('/delivery-zones', { all: includeInactive ? 1 : undefined }), staleTime: 5 * 60_000 });
  const list = q.data ?? [];
  const def = list.find((z) => z.isDefault && z.active) ?? list.find((z) => z.active);
  return { ...q, list, defaultId: def ? String(def.id) : '', options: list.filter((z) => z.active || includeInactive).map((z) => ({ value: String(z.id), label: z.name, hint: `৳${z.charge}` })) };
}

/** Ship করার সময় courier বাছাই (credential ছাড়া) */
export function useCourierOptions() {
  const q = useQuery({ queryKey: ['/couriers/options'], queryFn: () => get<CourierOption[]>('/couriers/options'), staleTime: 5 * 60_000 });
  const list = q.data ?? [];
  return { ...q, list, defaultId: list[0] ? String(list[0].id) : '', options: list.map((c) => ({ value: String(c.id), label: c.name })) };
}

export const useOrderSettings = () => useSetting<OrderSettings>('orders');

/** এলাকার charge + ওজন বেশি হলে প্রতি কেজি (বা অংশে) বাড়তি — backend-এর zoneCharge-এর সমান */
export function zoneCharge(zone: DeliveryZone | undefined | null, weightGrams: number) {
  if (!zone) return 0;
  const over = Math.max(0, weightGrams - zone.baseWeightGrams);
  return Math.round((zone.charge + Math.ceil(over / 1000) * zone.extraPerKg) * 100) / 100;
}
