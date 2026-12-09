import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthUser, can, CurrentUser, Perm } from '../auth/decorators';
import { tr } from '../common/i18n';
import { round2 } from '../common/validation';

const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
function range(q: { from?: string; to?: string }) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const from = isDate(q.from) ? q.from! : today.slice(0, 8) + '01';
  const to = isDate(q.to) ? q.to! : today;
  if (from > to) throw new BadRequestException(tr('শুরুর তারিখ শেষের পরে হতে পারে না', 'The start date cannot be after the end date'));
  return { from, to };
}
const r2 = (o: any) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? round2(v) : v]));

/**
 * হিসাবের নিয়ম (requirement §৪):
 * - বিক্রি গোনা হয় saleDate-এ (online: delivered/returned-এর দিন; দোকান/wholesale: বিক্রির দিন)
 * - বিক্রি = finalTotal (আসলে যত টাকার বিক্রি; returned-এ রেখে দেওয়া advance)
 * - ক্রয় মূল্য = রাখা পণ্য × snapshot দাম
 * - courier/COD/return charge, packaging, নষ্ট ফেরত মাল — সরাসরি খরচ
 * - অফিস খরচ, account transfer-এর charge, stock নষ্ট/সমন্বয় — আলাদা লাইনে
 */
@Controller('reports')
export class ReportsController {
  constructor(private ds: DataSource) {}

  @Perm('reports.profit', 'products.cost') @Get('profit')
  async profit(@Query() q: { from?: string; to?: string; group?: string }) {
    const { from, to } = range(q);
    const unit = q.group === 'month' ? 'month' : q.group === 'year' ? 'year' : 'day';
    const p = `to_char(date_trunc('${unit}', d)::date, '${unit === 'day' ? 'YYYY-MM-DD' : unit === 'month' ? 'YYYY-MM' : 'YYYY'}')`;
    const rows = await this.ds.query(
      `WITH o AS (
         SELECT o.id, o."saleDate" AS d, o.status, o.channel, o."finalTotal"::float AS sales, o."deliveryCharge"::float AS delivery,
                o."courierCharge"::float + o."codCharge"::float AS courier, o."returnCharge"::float AS ret, o."packagingCost"::float AS pack,
                (SELECT COALESCE(SUM((i.quantity - i."returnedQty") * COALESCE(i."unitCost", 0)), 0) FROM sales_order_item i WHERE i."orderId" = o.id)::float AS cogs,
                (SELECT COALESCE(SUM(i."damagedQty" * COALESCE(i."unitCost", 0)), 0) FROM sales_order_item i WHERE i."orderId" = o.id)::float AS damaged
         FROM sales_order o WHERE o."saleDate" BETWEEN $1 AND $2 AND o.status IN ('delivered', 'partial', 'returned', 'completed')),
       x AS (SELECT e.date AS d, e.amount::float AS amount, t.label FROM expense e JOIN lookup t ON t.id = e."typeId" WHERE e."voidedAt" IS NULL AND e.date BETWEEN $1 AND $2),
       f AS (SELECT date AS d, fee::float AS fee FROM account_transfer WHERE "voidedAt" IS NULL AND fee > 0 AND date BETWEEN $1 AND $2),
       s AS (SELECT date AS d, -(quantity * "unitCost")::float AS loss, type FROM stock_movement WHERE type IN ('wastage', 'adjust') AND "refType" IS DISTINCT FROM 'order' AND date BETWEEN $1 AND $2),
       periods AS (
         SELECT ${p} AS period FROM o UNION SELECT ${p} FROM x UNION SELECT ${p} FROM f UNION SELECT ${p} FROM s)
       SELECT period,
         (SELECT COALESCE(SUM(sales), 0) FROM o WHERE ${p} = period AND status <> 'returned') AS sales,
         (SELECT COALESCE(SUM(sales), 0) FROM o WHERE ${p} = period AND status = 'returned') AS "keptAdvance",
         (SELECT COALESCE(SUM(cogs), 0) FROM o WHERE ${p} = period) AS cogs,
         (SELECT COALESCE(SUM(courier), 0) FROM o WHERE ${p} = period AND status <> 'returned') AS "courierCost",
         (SELECT COALESCE(SUM(pack), 0) FROM o WHERE ${p} = period) AS packaging,
         (SELECT COALESCE(SUM(courier + ret + damaged), 0) FROM o WHERE ${p} = period AND status = 'returned')
           + (SELECT COALESCE(SUM(ret + damaged), 0) FROM o WHERE ${p} = period AND status = 'partial') AS "returnLoss",
         (SELECT COALESCE(SUM(amount), 0) FROM x WHERE ${p} = period) + (SELECT COALESCE(SUM(fee), 0) FROM f WHERE ${p} = period) AS expenses,
         (SELECT COALESCE(SUM(loss), 0) FROM s WHERE ${p} = period) AS "stockLoss",
         (SELECT COUNT(*) FROM o WHERE ${p} = period AND status <> 'returned')::int AS orders,
         (SELECT COUNT(*) FROM o WHERE ${p} = period AND status = 'returned')::int AS returns
       FROM periods ORDER BY period`.replaceAll('${p}', p), [from, to]);
    const out = rows.map((r: any) => {
      const n = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === 'period' ? v : Number(v)])) as any;
      n.revenue = n.sales + n.keptAdvance;
      n.grossProfit = n.revenue - n.cogs;
      n.netProfit = n.grossProfit - n.courierCost - n.packaging - n.returnLoss - n.expenses - n.stockLoss;
      return r2(n);
    });
    const keys = ['sales', 'keptAdvance', 'revenue', 'cogs', 'grossProfit', 'courierCost', 'packaging', 'returnLoss', 'expenses', 'stockLoss', 'netProfit', 'orders', 'returns'];
    const total = r2(Object.fromEntries(keys.map((k) => [k, out.reduce((s: number, r: any) => s + r[k], 0)])));
    const byType = await this.ds.query(
      `SELECT t.label, SUM(e.amount)::float AS amount, COUNT(*)::int AS n FROM expense e JOIN lookup t ON t.id = e."typeId"
       WHERE e."voidedAt" IS NULL AND e.date BETWEEN $1 AND $2 GROUP BY t.label ORDER BY 2 DESC`, [from, to]);
    const byChannel = await this.ds.query(
      `SELECT channel, COUNT(*)::int AS orders, COALESCE(SUM("finalTotal"), 0)::float AS sales FROM sales_order
       WHERE "saleDate" BETWEEN $1 AND $2 AND status IN ('delivered', 'partial', 'completed') GROUP BY channel`, [from, to]);
    return { from, to, group: unit, rows: out, total, expensesByType: byType, byChannel };
  }

  /** পণ্য অনুযায়ী বিক্রি (ও লাভ, অনুমতি থাকলে) */
  @Perm('reports.sales') @Get('products')
  async products(@Query() q: { from?: string; to?: string }, @CurrentUser() u: AuthUser) {
    const { from, to } = range(q);
    const rows = await this.ds.query(
      `SELECT v.id, v.sku, v.name AS "variantName", p.name AS "productName", cat.label AS category,
              SUM(i.quantity - i."returnedQty")::float AS qty, SUM((i.quantity - i."returnedQty") * i."unitPrice")::float AS sales,
              SUM((i.quantity - i."returnedQty") * COALESCE(i."unitCost", 0))::float AS cogs, SUM(i."returnedQty")::float AS returned, COUNT(DISTINCT o.id)::int AS orders
       FROM sales_order_item i JOIN sales_order o ON o.id = i."orderId" JOIN product_variant v ON v.id = i."variantId" JOIN product p ON p.id = v."productId"
       LEFT JOIN lookup cat ON cat.id = p."categoryId"
       WHERE o."saleDate" BETWEEN $1 AND $2 AND o.status IN ('delivered', 'partial', 'returned', 'completed')
       GROUP BY v.id, p.name, cat.label ORDER BY sales DESC`, [from, to]);
    const cost = can(u, 'products.cost');
    return { from, to, rows: rows.map((r: any) => { const { cogs, ...rest } = r; return r2(cost ? { ...r, profit: r.sales - cogs, margin: r.sales ? ((r.sales - cogs) / r.sales) * 100 : 0 } : rest); }) };
  }

  /** Courier অনুযায়ী: কতগুলো গেল, delivered, return-এর হার, charge */
  @Perm('reports.sales') @Get('couriers')
  async couriers(@Query() q: { from?: string; to?: string }) {
    const { from, to } = range(q);
    const rows = await this.ds.query(
      `SELECT c.id, c.name, c.provider,
              COUNT(o.id)::int AS shipped,
              COUNT(o.id) FILTER (WHERE o.status = 'delivered')::int AS delivered,
              COUNT(o.id) FILTER (WHERE o.status = 'partial')::int AS partial,
              COUNT(o.id) FILTER (WHERE o.status = 'returned')::int AS returned,
              COUNT(o.id) FILTER (WHERE o.status = 'shipped')::int AS "inTransit",
              COALESCE(SUM(o."codCollected"), 0)::float AS collected,
              COALESCE(SUM(o."courierCharge" + o."codCharge" + o."returnCharge"), 0)::float AS charges
       FROM courier_account c JOIN sales_order o ON o."courierId" = c.id
       WHERE (o.shipped_date BETWEEN $1 AND $2) GROUP BY c.id ORDER BY shipped DESC`.replace('o.shipped_date', `(o."shippedAt" AT TIME ZONE 'Asia/Dhaka')::date`), [from, to]);
    return { from, to, rows: rows.map((r: any) => { const done = r.delivered + r.partial + r.returned; return r2({ ...r, returnRate: done ? (r.returned / done) * 100 : 0 }); }) };
  }

  /** উৎস অনুযায়ী অর্ডার (Facebook, WhatsApp…) */
  @Perm('reports.sales') @Get('sources')
  async sources(@Query() q: { from?: string; to?: string }) {
    const { from, to } = range(q);
    const rows = await this.ds.query(
      `SELECT COALESCE(s.label, '—') AS source, COUNT(o.id)::int AS orders,
              COUNT(o.id) FILTER (WHERE o.status IN ('delivered', 'partial', 'completed'))::int AS delivered,
              COUNT(o.id) FILTER (WHERE o.status = 'returned')::int AS returned, COUNT(o.id) FILTER (WHERE o.status = 'cancelled')::int AS cancelled,
              COALESCE(SUM(o."finalTotal") FILTER (WHERE o.status IN ('delivered', 'partial', 'completed')), 0)::float AS sales
       FROM sales_order o LEFT JOIN lookup s ON s.id = o."sourceId" WHERE o.date BETWEEN $1 AND $2 GROUP BY s.label ORDER BY orders DESC`, [from, to]);
    return { from, to, rows: rows.map(r2) };
  }

  /** Customer-এর বাকি, কত দিন ধরে (০–৩০, ৩১–৬০, ৬০+) — পুরনো invoice থেকে শোধ ধরে */
  @Perm('customers.balance') @Get('receivables')
  async receivables() {
    const rows = await this.ds.query(
      `WITH inv AS (
         SELECT o.id, o."customerId", o.date, o.total::float AS total,
                COALESCE((SELECT SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END) FROM customer_payment WHERE "orderId" = o.id AND "voidedAt" IS NULL), 0)::float AS paid
         FROM sales_order o WHERE o.channel <> 'online' AND o.status = 'completed' AND o."customerId" IS NOT NULL),
       pool AS (
         SELECT p."customerId", SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END)::float AS amt FROM customer_payment p
         LEFT JOIN sales_order so ON so.id = p."orderId"
         WHERE p."voidedAt" IS NULL AND p."customerId" IS NOT NULL AND (p."orderId" IS NULL OR (so.channel <> 'online' AND so.status <> 'completed')) GROUP BY p."customerId"),
       open AS (
         SELECT inv.*, GREATEST(total - paid, 0) AS rest,
                SUM(GREATEST(total - paid, 0)) OVER (PARTITION BY "customerId" ORDER BY date, id) AS cum
         FROM inv),
       alloc AS (
         SELECT o.*, GREATEST(LEAST(o.rest, o.cum - COALESCE(pl.amt, 0)), 0) AS due,
                ((now() AT TIME ZONE 'Asia/Dhaka')::date - o.date) AS age
         FROM open o LEFT JOIN pool pl ON pl."customerId" = o."customerId")
       SELECT c.id, c.code, c.name, c.phone, c."creditLimit"::float AS "creditLimit",
              SUM(a.due)::float AS due,
              SUM(a.due) FILTER (WHERE a.age <= 30)::float AS d30,
              SUM(a.due) FILTER (WHERE a.age BETWEEN 31 AND 60)::float AS d60,
              SUM(a.due) FILTER (WHERE a.age > 60)::float AS d60plus,
              MIN(a.date) FILTER (WHERE a.due > 0) AS "oldest"
       FROM alloc a JOIN customer c ON c.id = a."customerId" GROUP BY c.id HAVING SUM(a.due) > 0.005 ORDER BY due DESC`);
    const out = rows.map((r: any) => r2({ ...r, d30: r.d30 ?? 0, d60: r.d60 ?? 0, d60plus: r.d60plus ?? 0 }));
    const total = r2({ due: out.reduce((s: number, r: any) => s + r.due, 0), d30: out.reduce((s: number, r: any) => s + r.d30, 0), d60: out.reduce((s: number, r: any) => s + r.d60, 0), d60plus: out.reduce((s: number, r: any) => s + r.d60plus, 0) });
    return { rows: out, total };
  }
}
