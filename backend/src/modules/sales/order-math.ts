import { round2, round3 } from '../../common/validation';

/** বিলের হিসাব: পণ্যের দাম = Σ(পরিমাণ × দাম); মোট = পণ্য + delivery − discount */
export function orderTotals(items: { quantity: number; unitPrice: number }[], deliveryCharge: number, discount: number) {
  const lines = items.map((i) => round2(i.quantity * i.unitPrice));
  const subtotal = round2(lines.reduce((s, x) => s + x, 0));
  return { lines, subtotal, total: round2(subtotal + deliveryCharge - discount) };
}

/** এলাকার charge + ওজন বেশি হলে প্রতি কেজি (বা অংশে) বাড়তি */
export function zoneCharge(zone: { charge: number; baseWeightGrams: number; extraPerKg: number } | null, weightGrams: number) {
  if (!zone) return 0;
  const over = Math.max(0, weightGrams - zone.baseWeightGrams);
  return round2(zone.charge + Math.ceil(over / 1000) * zone.extraPerKg);
}

/**
 * Courier-এর কাছে এই অর্ডারের পাওনা (মাইনাস = আমরা courier-কে দেব)
 * delivered/partial: আদায় − courier charge − COD charge − return charge
 * returned: −(courier charge + return charge)
 */
export function courierNet(o: { status: string; codCollected: number | null; courierCharge: number; codCharge: number; returnCharge: number }) {
  if (o.status === 'delivered' || o.status === 'partial') return round2((o.codCollected ?? 0) - o.courierCharge - o.codCharge - o.returnCharge);
  if (o.status === 'returned') return round2(-(o.courierCharge + o.returnCharge));
  return 0;
}

/** রাখা পণ্যের দাম (partial-এ ফেরত বাদ) */
export const keptValue = (items: { quantity: number; returnedQty: number; unitPrice: number }[]) =>
  round2(items.reduce((s, i) => s + round3(i.quantity - i.returnedQty) * i.unitPrice, 0));
