import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser, CurrentUser, Perm } from '../auth/decorators';
import { Product, Supplier } from '../entities';
import { nextCode, pick, toNum } from './util';

const FIELDS = ['name', 'category', 'unit', 'buyPrice', 'sellPrice', 'openingStock', 'minStock', 'notes', 'active'];

// ক্রয় মূল্য/লাভ শুধু 'products.cost' permission থাকলে দেখা যাবে
export const maskCost = (p: any, user: AuthUser) => {
  if (user.permissions.includes('products.cost')) return { ...p, profit: p.sellPrice - p.buyPrice, margin: p.sellPrice ? (p.sellPrice - p.buyPrice) / p.sellPrice : 0 };
  const { buyPrice, ...rest } = p;
  return rest;
};

@Controller('products')
export class ProductsController {
  constructor(@InjectRepository(Product) private repo: Repository<Product>, @InjectRepository(Supplier) private suppliers: Repository<Supplier>) {}

  @Perm('products.view') @Get()
  async list(@CurrentUser() u: AuthUser) {
    const rows = await this.repo.find({ order: { code: 'ASC' } });
    return rows.map((r) => maskCost(r, u));
  }

  @Perm('products.view') @Get('next-code')
  next() { return nextCode(this.repo, 'P').then((code) => ({ code })); }

  @Perm('products.create') @Post()
  async create(@Body() b: any, @CurrentUser() u: AuthUser) {
    const data = this.clean(b, true);
    data.code = b.code ? String(b.code).trim().toUpperCase() : await nextCode(this.repo, 'P');
    if (await this.repo.findOne({ where: { code: data.code } })) throw new ConflictException(`${data.code} আগে থেকেই আছে`);
    data.supplier = await this.findSupplier(b.supplierId);
    return maskCost(await this.repo.save(this.repo.create(data)), u);
  }

  @Perm('products.edit') @Put(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() b: any, @CurrentUser() u: AuthUser) {
    const p = await this.repo.findOne({ where: { id } });
    if (!p) throw new NotFoundException();
    Object.assign(p, this.clean(b, false));
    if (b.supplierId !== undefined) p.supplier = await this.findSupplier(b.supplierId);
    return maskCost(await this.repo.save(p), u);
  }

  @Perm('products.delete') @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number) {
    try { await this.repo.delete(id); } catch { throw new ConflictException('এই product-এর stock entry আছে, মোছা যাবে না। বরং inactive করুন।'); }
    return { ok: true };
  }

  private clean(b: any, creating: boolean) {
    const d = pick(b, FIELDS);
    if (creating && !String(b.name || '').trim()) throw new BadRequestException('Product-এর নাম দিন');
    for (const k of ['buyPrice', 'sellPrice', 'openingStock', 'minStock']) if (k in d || creating) d[k] = toNum(d[k], k);
    return d;
  }
  private async findSupplier(id: any) {
    if (!id) return null;
    const s = await this.suppliers.findOne({ where: { id: Number(id) } });
    if (!s) throw new BadRequestException('Supplier পাওয়া যায়নি');
    return s;
  }
}
