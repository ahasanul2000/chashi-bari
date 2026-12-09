import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository } from 'typeorm';
import { Perm } from '../auth/decorators';
import { Customer } from '../entities';
import { nextCode, pick } from './util';

const FIELDS = ['name', 'phone', 'district', 'address', 'source', 'notes'];

@Controller('customers')
export class CustomersController {
  constructor(@InjectRepository(Customer) private repo: Repository<Customer>) {}

  @Perm('customers.view') @Get()
  list(@Query('q') q?: string) {
    const where = q ? [{ name: ILike(`%${q}%`) }, { phone: ILike(`%${q}%`) }, { code: ILike(`%${q}%`) }] : undefined;
    return this.repo.find({ where, order: { code: 'ASC' }, take: 1000 });
  }

  @Perm('customers.create') @Post()
  async create(@Body() b: any) {
    if (!String(b.name || '').trim()) throw new BadRequestException('Customer-এর নাম দিন');
    if (b.phone && (await this.repo.findOne({ where: { phone: String(b.phone).trim() } }))) throw new ConflictException('এই phone নম্বরে customer আগে থেকেই আছে');
    const code = b.code ? String(b.code).trim().toUpperCase() : await nextCode(this.repo, 'C');
    return this.repo.save(this.repo.create({ ...pick(b, FIELDS), code }));
  }

  @Perm('customers.edit') @Put(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() b: any) {
    const c = await this.repo.findOne({ where: { id } });
    if (!c) throw new NotFoundException();
    return this.repo.save(Object.assign(c, pick(b, FIELDS)));
  }

  @Perm('customers.delete') @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number) { await this.repo.delete(id); return { ok: true }; }
}
