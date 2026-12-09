import { BadRequestException, Body, Controller, Get, Post, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { assertWarehouse, AuthUser, can, CurrentUser, Perm } from '../../auth/decorators';
import { ListQuery, like } from '../../common/pagination';
import { nextDocCode } from '../../common/sequence';
import { parse, round3, zs } from '../../common/validation';
import { MOVEMENT_TYPES, Warehouse } from '../../entities';
import { StockService } from './stock.service';
import { tr, ze } from '../../common/i18n';

const adjustSchema = z.object({
  /** opening: শুরুর stock (দাম সহ) · wastage: নষ্ট · adjust: গণনার পর ঠিক করা (±) */
  type: z.enum(['opening', 'wastage', 'adjust']),
  warehouseId: zs.id(['গুদাম', 'Warehouse']),
  date: zs.pastDate(),
  note: zs.optText(1000),
  lines: z.array(z.object({
    variantId: zs.id(['পণ্য', 'Product']),
    quantity: z.coerce.number(ze('পরিমাণ দিন', 'Quantity is required')).refine((n) => n !== 0 && Math.abs(n) < 1e9, ze('পরিমাণ ০ হতে পারে না', 'Quantity cannot be 0')),
    unitCost: zs.optMoney(['ক্রয় মূল্য', 'Cost price']),
  })).min(1, ze('কমপক্ষে একটা পণ্য দিন', 'Add at least one product')).max(200),
});

@Controller('stock')
export class StockController {
  constructor(private ds: DataSource, private stock: StockService) {}

  /** Variant × গুদাম অনুযায়ী এখন কত আছে */
  @Perm('stock.view') @Get('levels')
  async levels(@Query() q: ListQuery, @CurrentUser() u: AuthUser) {
    const page = Math.max(1, Number(q.page) || 1), pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 50));
    const wh = q.warehouseId ? Number(q.warehouseId) : null;
    if (wh) assertWarehouse(u, wh);
    const whIds = wh ? [wh] : u.warehouseIds;
    const params: any[] = [whIds, q.q ? like(q.q) : null, q.categoryId ? Number(q.categoryId) : null];
    const statusFilter = { low: `AND s."onHand" > 0 AND s."onHand" <= v."minStock"`, out: `AND s."onHand" <= 0` }[q.status as string] ?? '';
    const sorts: Record<string, string> = { product: 'p.name', sku: 'v.sku', onHand: 's."onHand"', value: 's."onHand" * v."avgCost"' };
    const [sf, sd] = String(q.sort || 'product:asc').split(':');
    const order = `${sorts[sf] ?? 'p.name'} ${sd === 'desc' ? 'DESC' : 'ASC'}, v."sortOrder"`;
    const base = `
      FROM product_variant v JOIN product p ON p.id = v."productId"
      LEFT JOIN lookup cat ON cat.id = p."categoryId" LEFT JOIN lookup un ON un.id = p."unitId"
      LEFT JOIN (SELECT "variantId", SUM("onHand")::float AS "onHand", SUM(reserved)::float AS reserved FROM stock_level
                 WHERE ($1::int[] IS NULL OR "warehouseId" = ANY($1::int[])) GROUP BY "variantId") s0 ON s0."variantId" = v.id
      CROSS JOIN LATERAL (SELECT COALESCE(s0."onHand", 0) AS "onHand", COALESCE(s0.reserved, 0) AS reserved) s
      WHERE p.active AND v.active
        AND ($2::text IS NULL OR p.name ILIKE $2 OR v.sku ILIKE $2 OR v.name ILIKE $2 OR p.code ILIKE $2)
        AND ($3::int IS NULL OR p."categoryId" = $3) ${statusFilter}`;
    const [{ total }] = await this.ds.query(`SELECT COUNT(*)::int AS total ${base}`, params);
    const rows = await this.ds.query(
      `SELECT v.id, v.sku, v.name AS "variantName", p.id AS "productId", p.code AS "productCode", p.name AS "productName", cat.label AS category, un.label AS unit,
              v."minStock"::float AS "minStock", v."avgCost"::float AS "avgCost", s."onHand", s.reserved
       ${base} ORDER BY ${order} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, params);
    const showCost = can(u, 'products.cost');
    // প্রতি গুদামের ভাগ (দেখানো সারিগুলোর জন্য)
    const per = rows.length ? await this.ds.query(
      `SELECT sl."variantId", sl."warehouseId", sl."onHand"::float AS "onHand" FROM stock_level sl
       WHERE sl."variantId" = ANY($1) AND ($2::int[] IS NULL OR sl."warehouseId" = ANY($2::int[]))`, [rows.map((r: any) => r.id), whIds]) : [];
    return {
      total, page, pageSize,
      rows: rows.map((r: any) => {
        const available = round3(r.onHand - r.reserved);
        const status = r.onHand < 0 ? 'negative' : r.onHand === 0 ? 'out' : r.onHand <= r.minStock ? 'low' : 'ok';
        const out: any = { ...r, available, status, byWarehouse: Object.fromEntries(per.filter((x: any) => x.variantId === r.id).map((x: any) => [x.warehouseId, x.onHand])) };
        if (showCost) out.stockValue = Math.max(r.onHand, 0) * r.avgCost; else delete out.avgCost;
        return out;
      }),
    };
  }

  /** Ledger: প্রতিটা আসা-যাওয়া */
  @Perm('stock.view') @Get('movements')
  async movements(@Query() q: ListQuery, @CurrentUser() u: AuthUser) {
    const page = Math.max(1, Number(q.page) || 1), pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 50));
    const wh = q.warehouseId ? Number(q.warehouseId) : null;
    if (wh) assertWarehouse(u, wh);
    const params: any[] = [wh ? [wh] : u.warehouseIds, q.type && (MOVEMENT_TYPES as readonly string[]).includes(q.type) ? q.type : null,
      q.variantId ? Number(q.variantId) : null, q.from || null, q.to || null, q.q ? like(q.q) : null];
    const where = `WHERE ($1::int[] IS NULL OR m."warehouseId" = ANY($1::int[])) AND ($2::text IS NULL OR m.type = $2) AND ($3::int IS NULL OR m."variantId" = $3)
      AND ($4::date IS NULL OR m.date >= $4) AND ($5::date IS NULL OR m.date <= $5)
      AND ($6::text IS NULL OR p.name ILIKE $6 OR v.sku ILIKE $6 OR m."refCode" ILIKE $6)`;
    const from = `FROM stock_movement m JOIN product_variant v ON v.id = m."variantId" JOIN product p ON p.id = v."productId"
      JOIN warehouse w ON w.id = m."warehouseId" LEFT JOIN "user" cu ON cu.id = m."createdById"`;
    const [{ total }] = await this.ds.query(`SELECT COUNT(*)::int AS total ${from} ${where}`, params);
    const rows = await this.ds.query(
      `SELECT m.id, m.date, m.type, m.quantity::float AS quantity, m."unitCost"::float AS "unitCost", m."refType", m."refId", m."refCode", m.note, m."createdAt",
              v.id AS "variantId", v.sku, v.name AS "variantName", p.name AS "productName", w.id AS "warehouseId", w.name AS "warehouseName", cu.name AS "createdBy"
       ${from} ${where} ORDER BY m.date ${q.sort === 'date:asc' ? 'ASC' : 'DESC'}, m.id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, params);
    const showCost = can(u, 'products.cost');
    return { total, page, pageSize, rows: rows.map((r: any) => (showCost ? { ...r, value: r.quantity * r.unitCost } : { ...r, unitCost: undefined })) };
  }

  /** শুরুর stock, নষ্ট, বা গণনার পর ঠিক করা — এক কাগজে অনেক পণ্য */
  @Perm('stock.adjust') @Post('adjustments')
  async adjust(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(adjustSchema, body);
    assertWarehouse(u, b.warehouseId);
    if (b.type === 'wastage' && b.lines.some((l) => l.quantity < 0)) throw new BadRequestException(tr('নষ্টের পরিমাণ ধনাত্মক দিন', 'Wastage quantity must be positive'));
    if (b.type === 'opening' && b.lines.some((l) => l.quantity < 0)) throw new BadRequestException(tr('শুরুর stock ধনাত্মক দিন', 'Opening stock must be positive'));
    if (b.type === 'opening' && b.lines.some((l) => l.unitCost == null)) throw new BadRequestException(tr('শুরুর stock-এ ক্রয় মূল্য দিন', 'Enter the cost price for opening stock'));
    if ((b.type === 'opening' || (b.type === 'adjust' && b.lines.some((l) => l.unitCost != null))) && !can(u, 'products.cost'))
      throw new BadRequestException(tr('ক্রয় মূল্য দেওয়ার অনুমতি নেই', 'You do not have permission to set cost prices'));
    return this.ds.transaction(async (em) => {
      const w = await em.findOne(Warehouse, { where: { id: b.warehouseId, active: true } });
      if (!w) throw new BadRequestException(tr('গুদাম পাওয়া যায়নি', 'Warehouse not found'));
      const prefix = { opening: 'OS', wastage: 'WS', adjust: 'ADJ' }[b.type];
      const code = await nextDocCode(em, prefix, b.date);
      await this.stock.moveMany(em, b.lines.map((l) => ({
        date: b.date, type: b.type, variantId: l.variantId, warehouseId: b.warehouseId,
        quantity: b.type === 'wastage' ? -Math.abs(l.quantity) : l.quantity,
        unitCost: l.unitCost ?? null, refType: 'adjustment', refCode: code, note: b.note ?? null, userId: u.id,
      })), { allowNegative: can(u, 'stock.allow_negative') });
      return { code };
    });
  }
}
