import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { assertWarehouse, AuthUser, can, CurrentUser, Perm } from '../../auth/decorators';
import { itemCounts, ListQuery, like, paginate } from '../../common/pagination';
import { nextDocCode } from '../../common/sequence';
import { parse, zs } from '../../common/validation';
import { StockTransfer, StockTransferItem, Warehouse } from '../../entities';
import { StockService } from './stock.service';
import { tr, ze } from '../../common/i18n';

const createSchema = z.object({
  fromWarehouseId: zs.id(['কোন গুদাম থেকে', 'Source warehouse']),
  toWarehouseId: zs.id(['কোন গুদামে', 'Destination warehouse']),
  date: zs.pastDate(),
  note: zs.optText(1000),
  /** true হলে সঙ্গে সঙ্গে গ্রহণ (একই মানুষ দুই জায়গায়) */
  receiveNow: z.boolean().default(false),
  items: z.array(z.object({ variantId: zs.id(['পণ্য', 'Product']), quantity: zs.qty() })).min(1, ze('কমপক্ষে একটা পণ্য দিন', 'Add at least one product')).max(200),
});

/**
 * গুদাম থেকে গুদামে মাল পাঠানো।
 * পাঠালে: উৎস গুদামে কমে (in_transit)। গ্রহণ করলে: গন্তব্যে যোগ হয়। পথে থাকতে বাতিল করলে: উৎসে ফেরত।
 * খরচ বা গড় দাম বদলায় না — এটা বিক্রি বা খরচ নয়।
 */
@Controller('transfers')
export class TransfersController {
  constructor(private ds: DataSource, private stock: StockService) {}

  @Perm('transfers.view') @Get()
  list(@Query() q: ListQuery, @CurrentUser() u: AuthUser) {
    const qb = this.ds.getRepository(StockTransfer).createQueryBuilder('t')
      .leftJoinAndSelect('t.fromWarehouse', 'fw').leftJoinAndSelect('t.toWarehouse', 'tw')
      .leftJoinAndSelect('t.createdBy', 'cb').leftJoinAndSelect('t.receivedBy', 'rb');
    if (u.warehouseIds) qb.andWhere('(fw.id IN (:...w) OR tw.id IN (:...w))', { w: u.warehouseIds });
    if (q.status) qb.andWhere('t.status = :s', { s: q.status });
    if (q.warehouseId) qb.andWhere('(fw.id = :wid OR tw.id = :wid)', { wid: Number(q.warehouseId) });
    if (q.from) qb.andWhere('t.date >= :from', { from: q.from });
    if (q.to) qb.andWhere('t.date <= :to', { to: q.to });
    if (q.q) qb.andWhere('t.code ILIKE :q', { q: like(q.q) });
    return paginate(qb, q, { date: 't.date', code: 't.code', status: 't.status' }, 'date:desc').then(async (p) => {
      const cm = await itemCounts(this.ds, 'stock_transfer_item', 'transferId', p.rows.map((t) => t.id));
      return { ...p, rows: p.rows.map((t) => ({ ...slim(t), itemCount: cm.get(t.id) ?? 0 })) };
    });
  }

  @Perm('transfers.view') @Get(':id')
  async get(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    const t = await this.ds.getRepository(StockTransfer).findOne({ where: { id }, relations: { items: { variant: { product: true } } } });
    if (!t) throw new NotFoundException();
    if (u.warehouseIds && !u.warehouseIds.includes(t.fromWarehouse.id) && !u.warehouseIds.includes(t.toWarehouse.id)) throw new NotFoundException();
    const showCost = can(u, 'products.cost');
    return {
      ...slim(t),
      items: t.items.map((i) => ({
        id: i.id, quantity: i.quantity, ...(showCost ? { unitCost: i.unitCost } : {}),
        variant: { id: i.variant.id, sku: i.variant.sku, name: i.variant.name, productName: i.variant.product.name },
      })),
    };
  }

  @Perm('transfers.create') @Post()
  async create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(createSchema, body);
    if (b.fromWarehouseId === b.toWarehouseId) throw new BadRequestException(tr('একই গুদামে transfer হয় না', 'Cannot transfer to the same warehouse'));
    assertWarehouse(u, b.fromWarehouseId);
    if (b.receiveNow) { assertWarehouse(u, b.toWarehouseId); if (!can(u, 'transfers.receive')) throw new BadRequestException(tr('গ্রহণ করার অনুমতি নেই', 'You do not have permission to receive transfers')); }
    const ids = b.items.map((i) => i.variantId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException(tr('একই পণ্য দুবার দেওয়া হয়েছে', 'The same product appears twice'));
    return this.ds.transaction(async (em) => {
      const [from, to] = await Promise.all([em.findOne(Warehouse, { where: { id: b.fromWarehouseId, active: true } }), em.findOne(Warehouse, { where: { id: b.toWarehouseId, active: true } })]);
      if (!from || !to) throw new BadRequestException(tr('গুদাম পাওয়া যায়নি', 'Warehouse not found'));
      const t = em.create(StockTransfer, { code: await nextDocCode(em, 'TR', b.date), date: b.date, fromWarehouse: from, toWarehouse: to, status: 'in_transit', note: b.note ?? null, createdBy: { id: u.id } as any });
      await em.save(t);
      const res = await this.stock.moveMany(em, b.items.map((i) => ({
        date: b.date, type: 'transfer_out' as const, variantId: i.variantId, warehouseId: from.id, quantity: -i.quantity,
        refType: 'transfer', refId: t.id, refCode: t.code, userId: u.id,
      })), { allowNegative: can(u, 'stock.allow_negative') });
      await em.save(b.items.map((i, k) => em.create(StockTransferItem, { transfer: t, variant: { id: i.variantId } as any, quantity: i.quantity, unitCost: res[k].unitCost })));
      if (b.receiveNow) await this.doReceive(em, t.id, u, b.date);
      return { id: t.id, code: t.code };
    });
  }

  @Perm('transfers.receive') @Post(':id/receive')
  async receive(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const { date } = parse(z.object({ date: zs.pastDate() }), body);
    return this.ds.transaction((em) => this.doReceive(em, id, u, date));
  }

  @Perm('transfers.cancel') @Post(':id/cancel')
  async cancel(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const { reason } = parse(z.object({ reason: zs.text(['বাতিলের কারণ', 'Reason for cancelling'], 500) }), body);
    return this.ds.transaction(async (em) => {
      const t = await this.lockTransfer(em, id);
      if (t.status !== 'in_transit') throw new BadRequestException(tr('শুধু পথে থাকা transfer বাতিল করা যায়', 'Only in-transit transfers can be cancelled'));
      assertWarehouse(u, t.fromWarehouse.id);
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      await this.stock.moveMany(em, t.items.map((i) => ({
        date: today, type: 'transfer_in' as const, variantId: i.variant.id, warehouseId: t.fromWarehouse.id, quantity: i.quantity, unitCost: i.unitCost,
        refType: 'transfer', refId: t.id, refCode: t.code, note: `${tr('বাতিল', 'Cancelled')}: ${reason}`, userId: u.id,
      })));
      await em.update(StockTransfer, t.id, { status: 'cancelled', note: [t.note, `${tr('বাতিল', 'Cancelled')}: ${reason}`].filter(Boolean).join('\n') });
      return { ok: true };
    });
  }

  private async doReceive(em: any, id: number, u: AuthUser, date: string) {
    const t = await this.lockTransfer(em, id);
    if (t.status !== 'in_transit') throw new BadRequestException(tr('এই transfer আগেই গ্রহণ বা বাতিল হয়েছে', 'This transfer has already been received or cancelled'));
    assertWarehouse(u, t.toWarehouse.id);
    if (date < t.date) throw new BadRequestException(tr('গ্রহণের তারিখ পাঠানোর আগের হতে পারে না', 'Receive date cannot be before the send date'));
    await this.stock.moveMany(em, t.items.map((i) => ({
      date, type: 'transfer_in' as const, variantId: i.variant.id, warehouseId: t.toWarehouse.id, quantity: i.quantity, unitCost: i.unitCost,
      refType: 'transfer', refId: t.id, refCode: t.code, userId: u.id,
    })));
    await em.update(StockTransfer, t.id, { status: 'received', receivedBy: { id: u.id }, receivedAt: new Date() });
    return { ok: true };
  }

  /** দুজন একসাথে গ্রহণ/বাতিল করলেও একবারই হয় */
  private async lockTransfer(em: any, id: number) {
    await em.query(`SELECT id FROM stock_transfer WHERE id = $1 FOR UPDATE`, [id]);
    const t = await em.findOne(StockTransfer, { where: { id }, relations: { items: { variant: true } } });
    if (!t) throw new NotFoundException();
    return t as StockTransfer;
  }
}

function slim(t: any) {
  return {
    id: t.id, code: t.code, date: t.date, status: t.status, note: t.note, createdAt: t.createdAt, receivedAt: t.receivedAt,
    fromWarehouse: { id: t.fromWarehouse.id, name: t.fromWarehouse.name }, toWarehouse: { id: t.toWarehouse.id, name: t.toWarehouse.name },
    createdBy: t.createdBy?.name ?? null, receivedBy: t.receivedBy?.name ?? null,
  };
}
