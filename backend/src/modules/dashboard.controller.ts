import { Controller, Get } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthUser, CurrentUser, Perm } from '../auth/decorators';
import { STOCK_SQL, statusOf } from './stock.controller';

@Controller('dashboard')
export class DashboardController {
  constructor(private ds: DataSource) {}

  @Perm('dashboard.view') @Get()
  async get(@CurrentUser() u: AuthUser) {
    const rows = await this.ds.query(STOCK_SQL);
    let low = 0, out = 0, value = 0;
    const attention: any[] = [];
    for (const r of rows) {
      const left = r.opening + r.purchased - r.sold - r.wastage + r.adjust;
      const st = statusOf(left, r.min);
      if (st === 'low') low++;
      if (st === 'out' || st === 'negative') out++;
      value += Math.max(left, 0) * r.buyPrice;
      if (st !== 'ok') attention.push({ code: r.code, name: r.name, left, min: r.min, status: st });
    }
    const [{ customers }] = await this.ds.query(`SELECT COUNT(*)::int AS customers FROM customer`);
    const d: any = { products: rows.length, lowStock: low, outOfStock: out, customers, attention: attention.slice(0, 15) };
    if (u.permissions.includes('products.cost')) {
      d.stockValue = value;
      const [s] = await this.ds.query(`SELECT COALESCE(SUM(CASE WHEN type='purchase' THEN quantity*"unitCost" END),0)::float - COALESCE(SUM(CASE WHEN type IN ('purchase','supplier_payment') THEN paid END),0)::float AS due FROM stock_movement`);
      d.supplierDue = s.due;
    }
    return d;
  }
}
