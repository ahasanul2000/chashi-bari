import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Perm } from '../auth/decorators';
import { Supplier } from '../entities';
import { nextCode, pick } from './util';

const FIELDS = ['name', 'company', 'phone', 'location', 'items', 'notes'];

@Controller('suppliers')
export class SuppliersController {
  constructor(@InjectRepository(Supplier) private repo: Repository<Supplier>, private ds: DataSource) {}

  // কেনা / পরিশোধ / বাকি — stock in-out থেকে হিসাব
  @Perm('suppliers.view') @Get()
  async list() {
    const rows = await this.ds.query(`
      SELECT s.*,
        COALESCE(SUM(CASE WHEN m.type='purchase' THEN m.quantity*m."unitCost" END),0)::float AS "totalBought",
        COALESCE(SUM(CASE WHEN m.type IN ('purchase','supplier_payment') THEN m.paid END),0)::float AS "totalPaid",
        MAX(CASE WHEN m.type='purchase' THEN m.date END) AS "lastPurchase"
      FROM supplier s LEFT JOIN stock_movement m ON m."supplierId"=s.id
      GROUP BY s.id ORDER BY s.code`);
    return rows.map((r: any) => ({ ...r, due: r.totalBought - r.totalPaid }));
  }

  @Perm('suppliers.create') @Post()
  async create(@Body() b: any) {
    if (!String(b.name || '').trim()) throw new BadRequestException('Supplier-এর নাম দিন');
    const code = b.code ? String(b.code).trim().toUpperCase() : await nextCode(this.repo, 'S');
    if (await this.repo.findOne({ where: { code } })) throw new ConflictException(`${code} আগে থেকেই আছে`);
    return this.repo.save(this.repo.create({ ...pick(b, FIELDS), code }));
  }

  @Perm('suppliers.edit') @Put(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() b: any) {
    const s = await this.repo.findOne({ where: { id } });
    if (!s) throw new NotFoundException();
    return this.repo.save(Object.assign(s, pick(b, FIELDS)));
  }

  @Perm('suppliers.delete') @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number) { await this.repo.delete(id); return { ok: true }; }
}
