import { Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { Perm } from '../../auth/decorators';
import { tr } from '../../common/i18n';
import { parse, zs } from '../../common/validation';
import { DeliveryZone } from '../../entities';

const schema = z.object({
  name: zs.text(['এলাকার নাম', 'Zone name'], 80), charge: zs.money(['Charge', 'Charge']),
  baseWeightGrams: z.coerce.number().int().min(0).max(100000).default(1000), extraPerKg: zs.money(['প্রতি কেজিতে বাড়তি', 'Extra per kg']).default(0),
  sortOrder: z.coerce.number().int().optional(), active: z.boolean().optional(), isDefault: z.boolean().optional(),
});

@Controller('delivery-zones')
export class ZonesController {
  constructor(private ds: DataSource) {}

  @Get()
  list(@Query('all') all?: string) {
    return this.ds.getRepository(DeliveryZone).find({ where: all ? {} : { active: true }, order: { sortOrder: 'ASC', name: 'ASC' } });
  }

  @Perm('settings.delivery') @Post()
  create(@Body() body: any) {
    const b = parse(schema, body);
    return this.ds.transaction(async (em) => {
      if (await em.findOne(DeliveryZone, { where: { name: b.name } })) throw new ConflictException(tr(`"${b.name}" আগে থেকেই আছে`, `"${b.name}" already exists`));
      if (b.isDefault) await em.update(DeliveryZone, { isDefault: true }, { isDefault: false });
      return em.save(em.create(DeliveryZone, { ...b, sortOrder: b.sortOrder ?? 0, active: b.active ?? true, isDefault: !!b.isDefault }));
    });
  }

  @Perm('settings.delivery') @Put(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    const b = parse(schema.partial(), body);
    return this.ds.transaction(async (em) => {
      const z0 = await em.findOne(DeliveryZone, { where: { id } });
      if (!z0) throw new NotFoundException();
      if (b.name && b.name !== z0.name && (await em.findOne(DeliveryZone, { where: { name: b.name } }))) throw new ConflictException(tr(`"${b.name}" আগে থেকেই আছে`, `"${b.name}" already exists`));
      if (b.isDefault) await em.update(DeliveryZone, { isDefault: true }, { isDefault: false });
      Object.assign(z0, Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)));
      return em.save(z0);
    });
  }

  @Perm('settings.delivery') @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number) {
    const [{ n }] = await this.ds.query(`SELECT COUNT(*)::int AS n FROM sales_order WHERE "zoneId" = $1`, [id]);
    if (n) throw new ConflictException(tr('এই এলাকায় অর্ডার আছে, মোছা যাবে না। বন্ধ করে দিন।', 'Orders use this zone; deactivate it instead.'));
    await this.ds.getRepository(DeliveryZone).delete(id);
    return { ok: true };
  }
}
