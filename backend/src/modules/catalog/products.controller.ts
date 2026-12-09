import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import { AnyPerm, AuthUser, can, CurrentUser, Perm } from '../../auth/decorators';
import { ListQuery, like, paginate } from '../../common/pagination';
import { nextSimpleCode } from '../../common/sequence';
import { parse, round3, zs } from '../../common/validation';
import { Lookup, Product, ProductVariant, Supplier } from '../../entities';
import { tr, ze } from '../../common/i18n';

const variantSchema = z.object({
  id: zs.optId(),
  name: z.string().trim().max(80).default(''),
  sku: zs.optText(40),
  barcode: zs.optText(64),
  sellPrice: zs.money(['বিক্রয় মূল্য', 'Sale price']),
  wholesalePrice: zs.optMoney(['Wholesale দাম', 'Wholesale price']),
  weightGrams: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().min(0).nullable().optional()),
  minStock: zs.money(['Minimum stock', 'Minimum stock']).default(0),
  active: z.boolean().default(true),
});
const productSchema = z.object({
  name: zs.text(['পণ্যের নাম', 'Product name'], 150),
  code: zs.optText(20),
  categoryId: zs.optId(),
  unitId: zs.optId(),
  supplierId: zs.optId(),
  description: zs.optText(5000),
  notes: zs.optText(2000),
  active: z.boolean().default(true),
  variants: z.array(variantSchema).min(1, ze('কমপক্ষে একটা size/variant দিন', 'Add at least one size/variant')).max(50),
});

@Controller('products')
export class ProductsController {
  constructor(private ds: DataSource) {}

  @Perm('products.view') @Get()
  async list(@Query() q: ListQuery, @CurrentUser() u: AuthUser) {
    const qb = this.ds.getRepository(Product).createQueryBuilder('p')
      .leftJoinAndSelect('p.category', 'cat').leftJoinAndSelect('p.unit', 'unit').leftJoinAndSelect('p.supplier', 'sup')
      .leftJoinAndSelect('p.variants', 'v');
    if (q.q) qb.andWhere(`(p.name ILIKE :q OR p.code ILIKE :q OR v.sku ILIKE :q OR v.barcode = :exact)`, { q: like(q.q), exact: q.q });
    if (q.categoryId) qb.andWhere('cat.id = :c', { c: Number(q.categoryId) });
    if (q.active === 'true' || q.active === 'false') qb.andWhere('p.active = :a', { a: q.active === 'true' });
    const page = await paginate(qb, q, { code: 'p.code', name: 'p.name', category: 'cat.label', updatedAt: 'p.updatedAt' }, 'code:asc');
    const stock = await this.stockFor(page.rows.flatMap((p) => p.variants.map((v) => v.id)), u);
    return { ...page, rows: page.rows.map((p) => this.present(p, u, stock)) };
  }

  /** Combobox-এর জন্য: variant খোঁজা (নাম, SKU, barcode), কোনো গুদামের stock সহ */
  @AnyPerm('products.view', 'pos.sell', 'wholesale.sell', 'orders.create') @Get('variants/search')
  async searchVariants(@Query('q') q = '', @Query('warehouseId') warehouseId: string, @Query('limit') limit = '20', @CurrentUser() u: AuthUser) {
    const wh = Number.isInteger(Number(warehouseId)) && Number(warehouseId) > 0 ? Number(warehouseId) : null;
    if (wh && u.warehouseIds && !u.warehouseIds.includes(wh)) return [];
    // গুদাম: নির্দিষ্টটা, নইলে user-এর অনুমতির সব (null = সব)
    const whIds = wh ? [wh] : u.warehouseIds;
    const params: any[] = [like(q.trim()), q.trim(), Math.min(Number(limit) || 20, 50), whIds];
    const whFilter = `AND ($4::int[] IS NULL OR sl."warehouseId" = ANY($4::int[]))`;
    const rows = await this.ds.query(
      `SELECT v.id, v.sku, v.name AS "variantName", v.barcode, v."sellPrice"::float AS "sellPrice", v."wholesalePrice"::float AS "wholesalePrice", v."weightGrams",
              v."avgCost"::float AS "avgCost", p.id AS "productId", p.code AS "productCode", p.name AS "productName", un.label AS unit,
              COALESCE(SUM(sl."onHand"), 0)::float AS "onHand", COALESCE(SUM(sl.reserved), 0)::float AS reserved
       FROM product_variant v JOIN product p ON p.id = v."productId" LEFT JOIN lookup un ON un.id = p."unitId"
       LEFT JOIN stock_level sl ON sl."variantId" = v.id ${whFilter}
       WHERE v.active AND p.active AND (p.name ILIKE $1 OR v.name ILIKE $1 OR v.sku ILIKE $1 OR p.code ILIKE $1 OR v.barcode = $2)
       GROUP BY v.id, p.id, un.label ORDER BY (v.barcode = $2) DESC NULLS LAST, p.name, v."sortOrder" LIMIT $3`, params);
    return rows.map((r: any) => {
      const label = `${r.productName}${r.variantName ? ' — ' + r.variantName : ''}`;
      const out = { ...r, label, available: round3(r.onHand - r.reserved) };
      if (!can(u, 'products.cost')) delete out.avgCost;
      return out;
    });
  }

  @Perm('products.view') @Get(':id')
  async get(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    const p = await this.ds.getRepository(Product).findOne({ where: { id }, relations: { variants: true, supplier: true } });
    if (!p) throw new NotFoundException();
    const stock = await this.stockFor(p.variants.map((v) => v.id), u, true);
    return this.present(p, u, stock);
  }

  @Perm('products.create') @Post()
  async create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(productSchema, body);
    const id = await this.ds.transaction(async (em) => {
      const code = (b.code?.toUpperCase()) || (await this.freeCode(em));
      if (await em.findOne(Product, { where: { code } })) throw new ConflictException(tr(`${code} আগে থেকেই আছে`, `${code} already exists`));
      const p = em.create(Product, { code, name: b.name, description: b.description ?? null, notes: b.notes ?? null, active: b.active, ...(await this.refs(em, b)) });
      await em.save(p);
      await this.saveVariants(em, p, b.variants);
      return p.id;
    });
    return this.get(id, u);
  }

  @Perm('products.edit') @Put(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(productSchema, body);
    await this.ds.transaction(async (em) => {
      const p = await em.findOne(Product, { where: { id }, relations: { variants: true } });
      if (!p) throw new NotFoundException();
      if (b.code && b.code.toUpperCase() !== p.code) {
        if (await em.findOne(Product, { where: { code: b.code.toUpperCase() } })) throw new ConflictException(tr(`${b.code} আগে থেকেই আছে`, `${b.code} already exists`));
        p.code = b.code.toUpperCase();
      }
      Object.assign(p, { name: b.name, description: b.description ?? null, notes: b.notes ?? null, active: b.active, ...(await this.refs(em, b)) });
      await em.save(p);
      // তালিকায় না থাকা variant: ব্যবহার না হলে মোছা, হলে বন্ধ
      const keep = new Set(b.variants.map((v) => v.id).filter(Boolean));
      for (const old of p.variants.filter((v) => !keep.has(v.id))) {
        const used = await this.variantUsed(em, old.id);
        if (used) await em.update(ProductVariant, old.id, { active: false });
        else await em.delete(ProductVariant, old.id);
      }
      await this.saveVariants(em, p, b.variants);
    });
    return this.get(id, u);
  }

  /** লেনদেন থাকলে মোছা যায় না — বন্ধ করুন */
  @Perm('products.delete') @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number) {
    return this.ds.transaction(async (em) => {
      const p = await em.findOne(Product, { where: { id }, relations: { variants: true } });
      if (!p) throw new NotFoundException();
      for (const v of p.variants) if (await this.variantUsed(em, v.id)) throw new ConflictException(tr('এই পণ্যের stock বা কেনার হিসাব আছে, মোছা যাবে না। বন্ধ (inactive) করুন।', 'This product has stock or purchase history and cannot be deleted. Deactivate it instead.'));
      await em.delete(Product, id);
      return { ok: true };
    });
  }

  // ───── helpers ─────
  private async freeCode(em: EntityManager) {
    for (;;) {
      const c = await nextSimpleCode(em, 'P');
      if (!(await em.findOne(Product, { where: { code: c } }))) return c;
    }
  }

  private async refs(em: EntityManager, b: { categoryId?: number | null; unitId?: number | null; supplierId?: number | null }) {
    const lk = async (id: number | null | undefined, type: string, label: string) => {
      if (!id) return null;
      const l = await em.findOne(Lookup, { where: { id, type } });
      if (!l) throw new BadRequestException(tr(`${label} পাওয়া যায়নি`, `${label} not found`));
      return l;
    };
    const supplier = b.supplierId ? await em.findOne(Supplier, { where: { id: b.supplierId } }) : null;
    if (b.supplierId && !supplier) throw new BadRequestException(tr('Supplier পাওয়া যায়নি', 'Supplier not found'));
    return { category: await lk(b.categoryId, 'category', 'Category'), unit: await lk(b.unitId, 'unit', 'Unit'), supplier };
  }

  private async saveVariants(em: EntityManager, p: Product, list: z.infer<typeof variantSchema>[]) {
    const names = list.map((v) => v.name.toLowerCase());
    if (new Set(names).size !== names.length) throw new BadRequestException(tr('একই নামে দুটো size দেওয়া যাবে না', 'Two sizes cannot have the same name'));
    let n = 0;
    for (const [i, v] of list.entries()) {
      const existing = v.id ? await em.findOne(ProductVariant, { where: { id: v.id, product: { id: p.id } } }) : null;
      if (v.id && !existing) throw new BadRequestException(tr('Variant পাওয়া যায়নি', 'Variant not found'));
      let sku = v.sku?.toUpperCase() || existing?.sku;
      if (!sku) {
        do sku = `${p.code}-${++n}`; while (await em.findOne(ProductVariant, { where: { sku } }));
      }
      const clash = await em.findOne(ProductVariant, { where: { sku } });
      if (clash && clash.id !== existing?.id) throw new ConflictException(tr(`SKU ${sku} অন্য পণ্যে আছে`, `SKU ${sku} is used by another product`));
      if (v.barcode) {
        const bc = await em.findOne(ProductVariant, { where: { barcode: v.barcode } });
        if (bc && bc.id !== existing?.id) throw new ConflictException(tr(`Barcode ${v.barcode} অন্য পণ্যে আছে`, `Barcode ${v.barcode} is used by another product`));
      }
      const data = {
        name: v.name, sku, barcode: v.barcode ?? null, sellPrice: v.sellPrice, wholesalePrice: v.wholesalePrice ?? null,
        weightGrams: v.weightGrams ?? null, minStock: v.minStock, active: v.active, sortOrder: i,
      };
      if (existing) await em.update(ProductVariant, existing.id, data);
      else await em.save(em.create(ProductVariant, { ...data, product: { id: p.id } as Product }));
    }
  }

  private async variantUsed(em: EntityManager, variantId: number) {
    const [r] = await em.query(
      `SELECT EXISTS(SELECT 1 FROM stock_movement WHERE "variantId" = $1) OR EXISTS(SELECT 1 FROM purchase_item WHERE "variantId" = $1)
              OR EXISTS(SELECT 1 FROM stock_transfer_item WHERE "variantId" = $1) AS used`, [variantId]);
    return r.used;
  }

  private async stockFor(variantIds: number[], u: AuthUser, byWarehouse = false) {
    const map = new Map<number, { onHand: number; reserved: number; warehouses?: any[] }>();
    if (!variantIds.length) return map;
    const rows = await this.ds.query(
      `SELECT sl."variantId", w.id AS "warehouseId", w.name AS "warehouseName", sl."onHand"::float AS "onHand", sl.reserved::float AS reserved
       FROM stock_level sl JOIN warehouse w ON w.id = sl."warehouseId"
       WHERE sl."variantId" = ANY($1) ${u.warehouseIds ? `AND sl."warehouseId" = ANY($2)` : ''} ORDER BY w.code`,
      u.warehouseIds ? [variantIds, u.warehouseIds] : [variantIds]);
    for (const r of rows) {
      const m = map.get(r.variantId) ?? { onHand: 0, reserved: 0, warehouses: [] };
      m.onHand = round3(m.onHand + r.onHand); m.reserved = round3(m.reserved + r.reserved);
      if (byWarehouse) m.warehouses.push({ id: r.warehouseId, name: r.warehouseName, onHand: r.onHand, reserved: r.reserved });
      map.set(r.variantId, m);
    }
    return map;
  }

  private present(p: Product, u: AuthUser, stock: Map<number, any>) {
    const showCost = can(u, 'products.cost');
    const variants = [...(p.variants ?? [])].sort((a, b) => a.sortOrder - b.sortOrder).map((v) => {
      const s = stock.get(v.id) ?? { onHand: 0, reserved: 0, warehouses: [] };
      const out: any = { ...v, onHand: s.onHand, reserved: s.reserved, available: round3(s.onHand - s.reserved), warehouses: s.warehouses };
      if (showCost) { out.margin = v.sellPrice ? (v.sellPrice - v.avgCost) / v.sellPrice : null; out.stockValue = Math.max(s.onHand, 0) * v.avgCost; }
      else delete out.avgCost;
      return out;
    });
    return {
      id: p.id, code: p.code, name: p.name, description: p.description, notes: p.notes, active: p.active, createdAt: p.createdAt, updatedAt: p.updatedAt,
      category: p.category ? { id: p.category.id, label: p.category.label } : null,
      unit: p.unit ? { id: p.unit.id, label: p.unit.label } : null,
      supplier: p.supplier ? { id: p.supplier.id, code: p.supplier.code, name: p.supplier.name } : null,
      variants,
      totalOnHand: round3(variants.reduce((s, v) => s + v.onHand, 0)),
      lowStock: variants.some((v) => v.active && v.onHand <= v.minStock),
    };
  }
}
