import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AuthUser, CurrentUser, Perm } from '../auth/decorators';
import { Product, STOCK_TYPES, StockMovement, Supplier, User } from '../entities';
import { toNum } from './util';

// এখন আছে = শুরুর + কেনা − নষ্ট ± adjust  (Phase 2-তে বিক্রি বাদ যাবে)
export const STOCK_SQL = `
  SELECT p.id, p.code, p.name, p.category, p.unit, p."buyPrice"::float AS "buyPrice", p."sellPrice"::float AS "sellPrice",
    p."openingStock"::float AS opening, p."minStock"::float AS min,
    COALESCE(SUM(CASE WHEN m.type='purchase' THEN m.quantity END),0)::float AS purchased,
    COALESCE(SUM(CASE WHEN m.type='wastage' THEN m.quantity END),0)::float AS wastage,
    COALESCE(SUM(CASE WHEN m.type='adjust_plus' THEN m.quantity WHEN m.type='adjust_minus' THEN -m.quantity END),0)::float AS adjust,
    0::float AS sold
  FROM product p LEFT JOIN stock_movement m ON m."productId"=p.id
  WHERE p.active = true
  GROUP BY p.id ORDER BY p.code`;

export const statusOf = (left: number, min: number) => (left < 0 ? 'negative' : left === 0 ? 'out' : left <= min ? 'low' : 'ok');

@Controller('stock')
export class StockController {
  constructor(
    private ds: DataSource,
    @InjectRepository(StockMovement) private repo: Repository<StockMovement>,
    @InjectRepository(Product) private products: Repository<Product>,
    @InjectRepository(Supplier) private suppliers: Repository<Supplier>,
  ) {}

  @Perm('stock.view') @Get('levels')
  async levels(@CurrentUser() u: AuthUser) {
    const showCost = u.permissions.includes('products.cost');
    const rows = await this.ds.query(STOCK_SQL);
    return rows.map((r: any) => {
      const left = r.opening + r.purchased - r.sold - r.wastage + r.adjust;
      const out: any = { ...r, left, status: statusOf(left, r.min) };
      if (showCost) { out.stockValue = Math.max(left, 0) * r.buyPrice; out.wastageLoss = r.wastage * r.buyPrice; }
      delete out.buyPrice;
      return out;
    });
  }

  @Perm('stock.view') @Get('movements')
  async movements(@Query('from') from?: string, @Query('to') to?: string, @Query('type') type?: string, @Query('productId') productId?: string, @CurrentUser() u?: AuthUser) {
    const qb = this.repo.createQueryBuilder('m').leftJoinAndSelect('m.product', 'p').leftJoinAndSelect('m.supplier', 's').leftJoinAndSelect('m.createdBy', 'u').orderBy('m.date', 'DESC').addOrderBy('m.id', 'DESC').take(500);
    if (from) qb.andWhere('m.date >= :from', { from });
    if (to) qb.andWhere('m.date <= :to', { to });
    if (type) qb.andWhere('m.type = :type', { type });
    if (productId) qb.andWhere('p.id = :pid', { pid: Number(productId) });
    const rows = await qb.getMany();
    const showCost = u.permissions.includes('products.cost');
    return rows.map((m) => ({
      id: m.id, date: m.date, type: m.type, quantity: m.quantity, note: m.note, createdAt: m.createdAt,
      product: m.product && { id: m.product.id, code: m.product.code, name: m.product.name, unit: m.product.unit },
      supplier: m.supplier && { id: m.supplier.id, code: m.supplier.code, name: m.supplier.name },
      createdBy: m.createdBy?.name,
      ...(showCost ? { unitCost: m.unitCost, total: m.quantity * m.unitCost, paid: m.paid } : {}),
    }));
  }

  @Perm('stock.create') @Post('movements')
  async create(@Body() b: any, @CurrentUser() u: AuthUser) {
    if (!STOCK_TYPES.includes(b.type)) throw new BadRequestException('ধরন ঠিক নেই');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) throw new BadRequestException('তারিখ দিন (YYYY-MM-DD)');
    const isPayment = b.type === 'supplier_payment';
    const m = new StockMovement();
    m.date = b.date; m.type = b.type; m.note = b.note || null;
    m.createdBy = { id: u.id } as User;
    if (isPayment) {
      if (!b.supplierId) throw new BadRequestException('Supplier বাছুন');
      m.quantity = 0; m.unitCost = 0; m.paid = toNum(b.paid, 'পরিশোধ', { required: true });
    } else {
      const product = await this.products.findOne({ where: { id: Number(b.productId) } });
      if (!product) throw new BadRequestException('Product বাছুন');
      m.product = product;
      m.quantity = toNum(b.quantity, 'Quantity', { required: true });
      if (m.quantity <= 0) throw new BadRequestException('Quantity ০-এর বেশি হতে হবে');
      // Unit cost ফাঁকা থাকলে product-এর ক্রয় মূল্য
      m.unitCost = b.unitCost === undefined || b.unitCost === '' || b.unitCost === null ? product.buyPrice : toNum(b.unitCost, 'Unit Cost');
      m.paid = b.type === 'purchase' ? toNum(b.paid, 'পরিশোধ') : 0;
      if (b.type === 'purchase' && m.paid > m.quantity * m.unitCost) throw new BadRequestException('পরিশোধ মোট মূল্যের বেশি হতে পারে না');
    }
    if (b.supplierId) {
      const s = await this.suppliers.findOne({ where: { id: Number(b.supplierId) } });
      if (!s) throw new BadRequestException('Supplier পাওয়া যায়নি');
      m.supplier = s;
    } else if (b.type === 'purchase' && m.product?.supplier) m.supplier = m.product.supplier;
    const saved = await this.repo.save(m);
    return { id: saved.id };
  }

  @Perm('stock.delete') @Delete('movements/:id')
  async remove(@Param('id', ParseIntPipe) id: number) {
    const r = await this.repo.delete(id);
    if (!r.affected) throw new NotFoundException();
    return { ok: true };
  }
}
