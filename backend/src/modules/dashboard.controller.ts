import { Controller, Get } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthUser, can, CurrentUser, Perm } from '../auth/decorators';
import { round2 } from '../common/validation';

@Controller('dashboard')
export class DashboardController {
  constructor(private ds: DataSource) {}

  @Perm('dashboard.view') @Get()
  async get(@CurrentUser() u: AuthUser) {
    const wh = u.warehouseIds;
    const [s] = await this.ds.query(
      `WITH lv AS (
         SELECT v.id, v."minStock"::float AS min, v."avgCost"::float AS cost, COALESCE(SUM(sl."onHand"), 0)::float AS qty
         FROM product_variant v JOIN product p ON p.id = v."productId"
         LEFT JOIN stock_level sl ON sl."variantId" = v.id AND ($1::int[] IS NULL OR sl."warehouseId" = ANY($1::int[]))
         WHERE v.active AND p.active GROUP BY v.id)
       SELECT COUNT(*)::int AS variants,
              COUNT(*) FILTER (WHERE qty > 0 AND qty <= min)::int AS "lowStock",
              COUNT(*) FILTER (WHERE qty <= 0)::int AS "outOfStock",
              COALESCE(SUM(GREATEST(qty, 0) * cost), 0)::float AS "stockValue"
       FROM lv`, [wh]);
    const [{ products }] = await this.ds.query(`SELECT COUNT(*)::int AS products FROM product WHERE active`);
    const [{ customers }] = await this.ds.query(`SELECT COUNT(*)::int AS customers FROM customer`);
    const [{ inTransit }] = await this.ds.query(
      `SELECT COUNT(*)::int AS "inTransit" FROM stock_transfer WHERE status = 'in_transit' AND ($1::int[] IS NULL OR "fromWarehouseId" = ANY($1::int[]) OR "toWarehouseId" = ANY($1::int[]))`, [wh]);
    const attention = await this.ds.query(
      `SELECT v.id, v.sku, p.name AS "productName", v.name AS "variantName", COALESCE(SUM(sl."onHand"), 0)::float AS "onHand", v."minStock"::float AS "minStock"
       FROM product_variant v JOIN product p ON p.id = v."productId"
       LEFT JOIN stock_level sl ON sl."variantId" = v.id AND ($1::int[] IS NULL OR sl."warehouseId" = ANY($1::int[]))
       WHERE v.active AND p.active GROUP BY v.id, p.name HAVING COALESCE(SUM(sl."onHand"), 0) <= v."minStock"
       ORDER BY COALESCE(SUM(sl."onHand"), 0) - v."minStock", p.name LIMIT 15`, [wh]);

    const d: any = { products, variants: s.variants, lowStock: s.lowStock, outOfStock: s.outOfStock, customers, inTransit, attention };
    if (can(u, 'products.cost')) d.stockValue = round2(s.stockValue);
    if (can(u, 'suppliers.balance')) {
      const [due] = await this.ds.query(
        `SELECT (SELECT COALESCE(SUM("openingDue"), 0) FROM supplier) + (SELECT COALESCE(SUM(total), 0) FROM purchase WHERE status = 'received')
              - (SELECT COALESCE(SUM(amount), 0) FROM supplier_payment WHERE "voidedAt" IS NULL) AS due`);
      d.supplierDue = round2(Number(due.due));
      const [m] = await this.ds.query(
        `SELECT COALESCE(SUM(total), 0)::float AS total, COUNT(*)::int AS n FROM purchase
         WHERE status = 'received' AND date >= date_trunc('month', (now() AT TIME ZONE 'Asia/Dhaka'))::date`);
      d.purchasesThisMonth = { total: m.total, count: m.n };
    }
    return d;
  }
}
