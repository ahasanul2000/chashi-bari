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

    const d: any = { products, variants: s.variants, lowStock: s.lowStock, outOfStock: s.outOfStock, customers, transfersInTransit: inTransit, attention };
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

    // ── বিক্রি (Phase 3) ──
    if (can(u, 'orders.view') || can(u, 'pos.sell') || can(u, 'wholesale.sell')) {
      const [sale] = await this.ds.query(
        `WITH t AS (SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date AS today)
         SELECT COALESCE(SUM("finalTotal") FILTER (WHERE "saleDate" = t.today), 0)::float AS "todaySales",
                COUNT(*) FILTER (WHERE "saleDate" = t.today)::int AS "todayCount",
                COALESCE(SUM("finalTotal") FILTER (WHERE "saleDate" >= date_trunc('month', t.today)::date), 0)::float AS "monthSales",
                COUNT(*) FILTER (WHERE "saleDate" >= date_trunc('month', t.today)::date)::int AS "monthCount"
         FROM sales_order, t WHERE status IN ('delivered', 'partial', 'completed') AND ($1::int[] IS NULL OR "warehouseId" = ANY($1::int[]))`, [wh]);
      d.sales = sale;
      const pipe = await this.ds.query(
        `SELECT status, COUNT(*)::int AS n, COALESCE(SUM(total), 0)::float AS amount FROM sales_order
         WHERE channel = 'online' AND status IN ('pending', 'confirmed', 'packed', 'shipped') AND ($1::int[] IS NULL OR "warehouseId" = ANY($1::int[])) GROUP BY status`, [wh]);
      d.pipeline = Object.fromEntries(pipe.map((r: any) => [r.status, { count: r.n, amount: r.amount }]));
      const [{ n: newToday }] = await this.ds.query(
        `SELECT COUNT(*)::int AS n FROM sales_order WHERE channel = 'online' AND date = (now() AT TIME ZONE 'Asia/Dhaka')::date AND ($1::int[] IS NULL OR "warehouseId" = ANY($1::int[]))`, [wh]);
      d.ordersToday = newToday;
      const [{ n: rp }] = await this.ds.query(
        `SELECT COUNT(*)::int AS n FROM sales_order WHERE status IN ('returned', 'partial') AND "returnReceivedAt" IS NULL AND ($1::int[] IS NULL OR "warehouseId" = ANY($1::int[]))`, [wh]);
      d.returnPending = rp;
      const [{ n: ca }] = await this.ds.query(
        `SELECT COUNT(*)::int AS n FROM sales_order WHERE "courierAlert" IS NOT NULL AND ($1::int[] IS NULL OR "warehouseId" = ANY($1::int[]))`, [wh]);
      d.courierAlerts = ca;
      d.trend = await this.ds.query(
        `SELECT g::date AS date, COALESCE(SUM(o."finalTotal"), 0)::float AS sales, COUNT(o.id)::int AS orders
         FROM generate_series((now() AT TIME ZONE 'Asia/Dhaka')::date - 29, (now() AT TIME ZONE 'Asia/Dhaka')::date, '1 day') g
         LEFT JOIN sales_order o ON o."saleDate" = g::date AND o.status IN ('delivered', 'partial', 'completed') AND ($1::int[] IS NULL OR o."warehouseId" = ANY($1::int[]))
         GROUP BY g ORDER BY g`, [wh]);
    }
    if (can(u, 'reports.profit') && can(u, 'products.cost')) {
      const [m] = await this.ds.query(
        `WITH t AS (SELECT date_trunc('month', (now() AT TIME ZONE 'Asia/Dhaka'))::date AS m)
         SELECT (SELECT COALESCE(SUM(o."finalTotal" - o."courierCharge" - o."codCharge" - o."returnCharge" - o."packagingCost"
                   - (SELECT COALESCE(SUM((i.quantity - i."returnedQty" + i."damagedQty") * COALESCE(i."unitCost", 0)), 0) FROM sales_order_item i WHERE i."orderId" = o.id)), 0)
                 FROM sales_order o, t WHERE o."saleDate" >= t.m AND o.status IN ('delivered', 'partial', 'returned', 'completed'))::float AS gross,
                (SELECT COALESCE(SUM(amount), 0) FROM expense, t WHERE "voidedAt" IS NULL AND date >= t.m)::float AS expenses`);
      d.monthProfit = { beforeExpenses: round2(m.gross), expenses: round2(m.expenses), net: round2(m.gross - m.expenses) };
    }
    if (can(u, 'expenses.view')) {
      const [x] = await this.ds.query(`SELECT COALESCE(SUM(amount), 0)::float AS s FROM expense WHERE "voidedAt" IS NULL AND date >= date_trunc('month', (now() AT TIME ZONE 'Asia/Dhaka'))::date`);
      d.expensesThisMonth = round2(x.s);
    }
    if (can(u, 'accounts.view')) {
      d.accounts = await this.ds.query(
        `SELECT a.id, a.name, a.type, COALESCE(SUM(e.amount), 0)::float AS balance FROM account a LEFT JOIN account_entry e ON e."accountId" = a.id
         WHERE a.active GROUP BY a.id ORDER BY a."sortOrder", a.name`);
    }
    if (can(u, 'cod.view')) {
      const [c] = await this.ds.query(
        `SELECT COALESCE(SUM(CASE WHEN o.status IN ('delivered', 'partial') THEN COALESCE(o."codCollected", 0) - o."courierCharge" - o."codCharge" - o."returnCharge"
                                  WHEN o.status = 'returned' THEN -(o."courierCharge" + o."returnCharge") END), 0)::float AS due
         FROM sales_order o WHERE o.status IN ('delivered', 'partial', 'returned') AND o."courierId" IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM courier_payout_item i JOIN courier_payout p ON p.id = i."payoutId" WHERE i."orderId" = o.id AND p."voidedAt" IS NULL)`);
      const [t] = await this.ds.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM("codAmount"), 0)::float AS amount FROM sales_order WHERE status = 'shipped'`);
      d.courierDue = round2(c.due);
      d.inTransit = { count: t.n, cod: round2(t.amount) };
    }
    if (can(u, 'customers.balance')) {
      const [r] = await this.ds.query(
        `SELECT (SELECT COALESCE(SUM(total), 0) FROM sales_order WHERE channel <> 'online' AND status = 'completed' AND "customerId" IS NOT NULL)
              - (SELECT COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0) FROM customer_payment p LEFT JOIN sales_order so ON so.id = p."orderId"
                 WHERE p."voidedAt" IS NULL AND p."customerId" IS NOT NULL AND (so.id IS NULL OR so.channel <> 'online')) AS due`);
      d.customerDue = round2(Number(r.due));
    }
    return d;
  }
}
