import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { round3, round4 } from '../../common/validation';
import { MovementType, StockMovement } from '../../entities';
import { tr, ze } from '../../common/i18n';

export interface MoveInput {
  date: string;
  type: MovementType;
  variantId: number;
  warehouseId: number;
  /** চিহ্নসহ: + আসা, − যাওয়া */
  quantity: number;
  /** আসার সময় কেনা দাম। না দিলে গড় ক্রয় মূল্য ধরা হয় */
  unitCost?: number | null;
  refType?: string;
  refId?: number;
  refCode?: string;
  note?: string | null;
  userId?: number | null;
}

/** এই ধরনগুলো গড় ক্রয় মূল্য বদলায়; transfer শুধু জায়গা বদলায়, দাম নয় */
/** sale_return: যে দামে বের হয়েছিল সেই দামে ফেরে */
const COST_IN: MovementType[] = ['opening', 'purchase', 'adjust', 'sale_return'];

/**
 * Stock-এর একমাত্র দরজা। সব আসা-যাওয়া এখান দিয়ে, একটা transaction-এর ভেতরে।
 * - variant row lock করে, তাই একই পণ্যে দুটো কাজ একসাথে হলেও হিসাব ঠিক থাকে
 * - ledger-এ এক সারি লেখে, StockLevel ও গড় ক্রয় মূল্য বদলায়
 */
@Injectable()
export class StockService {
  async move(em: EntityManager, m: MoveInput, opts: { allowNegative?: boolean } = {}) {
    if (!m.quantity) throw new BadRequestException(tr('পরিমাণ ০ হতে পারে না', 'Quantity cannot be 0'));
    const qty = round3(m.quantity);

    // ১) variant lock (একই variant-এ সব কাজ সারিতে দাঁড়ায়)
    const [v] = await em.query(`SELECT id, sku, name, "avgCost"::float AS "avgCost", "productId" FROM product_variant WHERE id = $1 FOR UPDATE`, [m.variantId]);
    if (!v) throw new BadRequestException(tr('পণ্য পাওয়া যায়নি', 'Product not found'));

    // ২) এই গুদামের level (না থাকলে তৈরি) lock
    await em.query(`INSERT INTO stock_level ("variantId", "warehouseId", "onHand", reserved) VALUES ($1, $2, 0, 0) ON CONFLICT ("variantId", "warehouseId") DO NOTHING`, [m.variantId, m.warehouseId]);
    const [lvl] = await em.query(`SELECT id, "onHand"::float AS "onHand", reserved::float AS reserved FROM stock_level WHERE "variantId" = $1 AND "warehouseId" = $2 FOR UPDATE`, [m.variantId, m.warehouseId]);

    const newOnHand = round3(lvl.onHand + qty);
    if (qty < 0 && !opts.allowNegative && newOnHand < lvl.reserved) {
      const available = round3(lvl.onHand - lvl.reserved);
      const [p] = await em.query(`SELECT name FROM product WHERE id = $1`, [v.productId]);
      throw new BadRequestException(tr(`${p?.name ?? ''} ${v.name} (${v.sku}): এই গুদামে আছে ${available}, লাগবে ${-qty}`, `${p?.name ?? ''} ${v.name} (${v.sku}): ${available} in this warehouse, ${-qty} needed`));
    }

    // ৩) গড় ক্রয় মূল্য
    let unitCost = v.avgCost;
    let newAvg = v.avgCost;
    if (qty > 0 && COST_IN.includes(m.type) && m.unitCost !== undefined && m.unitCost !== null) {
      unitCost = m.unitCost;
      const total = await this.totalQty(em, m.variantId);
      const before = Math.max(total, 0); // মাইনাস stock-কে গড়ে ধরা হয় না
      newAvg = before + qty > 0 ? (before * v.avgCost + qty * unitCost) / (before + qty) : unitCost;
    } else if (qty < 0 && m.type === 'purchase_cancel' && m.unitCost != null) {
      // কেনা বাতিল: যে দামে এসেছিল সেই দামেই বের করে গড় আবার হিসাব
      unitCost = m.unitCost;
      const total = await this.totalQty(em, m.variantId);
      const remain = total + qty;
      newAvg = remain > 0 ? Math.max(0, (total * v.avgCost + qty * unitCost) / remain) : v.avgCost;
    } else if (qty > 0 && m.type === 'transfer_in' && m.unitCost != null) {
      unitCost = m.unitCost;
    }

    await em.query(`UPDATE stock_level SET "onHand" = $1 WHERE id = $2`, [newOnHand, lvl.id]);
    if (round4(newAvg) !== round4(v.avgCost)) await em.query(`UPDATE product_variant SET "avgCost" = $1 WHERE id = $2`, [round4(newAvg), m.variantId]);

    const row = em.create(StockMovement, {
      date: m.date, type: m.type, quantity: qty, unitCost: round4(unitCost),
      variant: { id: m.variantId }, warehouse: { id: m.warehouseId },
      refType: m.refType ?? null, refId: m.refId ?? null, refCode: m.refCode ?? null, note: m.note ?? null,
      createdBy: m.userId ? ({ id: m.userId } as any) : null,
    });
    await em.save(row);
    return { movementId: row.id, unitCost: round4(unitCost), onHand: newOnHand };
  }

  /** গড় দামের জন্য মোট মাল: সব গুদামে আছে + গুদামের মাঝে পথে আছে */
  private async totalQty(em: EntityManager, variantId: number): Promise<number> {
    const [r] = await em.query(
      `SELECT (SELECT COALESCE(SUM("onHand"), 0) FROM stock_level WHERE "variantId" = $1)
            + (SELECT COALESCE(SUM(i.quantity), 0) FROM stock_transfer_item i JOIN stock_transfer t ON t.id = i."transferId"
               WHERE i."variantId" = $1 AND t.status = 'in_transit') AS total`, [variantId]);
    return Number(r.total);
  }

  /** একাধিক লাইন: deadlock এড়াতে সবসময় variant id ক্রমে lock */
  async moveMany(em: EntityManager, lines: MoveInput[], opts: { allowNegative?: boolean } = {}) {
    const order = lines.map((_, i) => i).sort((a, b) => lines[a].variantId - lines[b].variantId || lines[a].warehouseId - lines[b].warehouseId);
    const out: Awaited<ReturnType<StockService['move']>>[] = new Array(lines.length);
    for (const i of order) out[i] = await this.move(em, lines[i], opts);
    return out; // input-এর ক্রমেই ফলাফল
  }

  /**
   * অর্ডারের জন্য মাল আটকানো (+) বা ছেড়ে দেওয়া (−)। হাতের stock বদলায় না।
   * বিক্রিযোগ্য = হাতে আছে − আটকে রাখা; তার বেশি আটকানো যায় না (allowNegative ছাড়া)
   */
  async reserve(em: EntityManager, variantId: number, warehouseId: number, qty: number, opts: { allowNegative?: boolean } = {}) {
    qty = round3(qty);
    if (!qty) return;
    const [v] = await em.query(`SELECT v.id, v.sku, v.name, p.name AS "productName" FROM product_variant v JOIN product p ON p.id = v."productId" WHERE v.id = $1 FOR UPDATE OF v`, [variantId]);
    if (!v) throw new BadRequestException(tr('পণ্য পাওয়া যায়নি', 'Product not found'));
    await em.query(`INSERT INTO stock_level ("variantId", "warehouseId", "onHand", reserved) VALUES ($1, $2, 0, 0) ON CONFLICT ("variantId", "warehouseId") DO NOTHING`, [variantId, warehouseId]);
    const [lvl] = await em.query(`SELECT id, "onHand"::float AS "onHand", reserved::float AS reserved FROM stock_level WHERE "variantId" = $1 AND "warehouseId" = $2 FOR UPDATE`, [variantId, warehouseId]);
    const next = round3(lvl.reserved + qty);
    if (qty > 0 && !opts.allowNegative && next > lvl.onHand) {
      const available = round3(Math.max(lvl.onHand - lvl.reserved, 0));
      throw new BadRequestException(tr(`${v.productName} ${v.name} (${v.sku}): বিক্রিযোগ্য আছে ${available}, লাগবে ${qty}`, `${v.productName} ${v.name} (${v.sku}): ${available} available, ${qty} needed`));
    }
    await em.query(`UPDATE stock_level SET reserved = $1 WHERE id = $2`, [Math.max(next, 0), lvl.id]);
  }

  async reserveMany(em: EntityManager, lines: { variantId: number; warehouseId: number; quantity: number }[], opts: { allowNegative?: boolean } = {}) {
    const sorted = [...lines].sort((a, b) => a.variantId - b.variantId || a.warehouseId - b.warehouseId);
    for (const l of sorted) await this.reserve(em, l.variantId, l.warehouseId, l.quantity, opts);
  }
}
