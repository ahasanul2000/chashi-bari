import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { z } from 'zod';
import { Perm } from '../../auth/decorators';
import { decryptJson, encryptJson, mask } from '../../common/crypto';
import { nextSimpleCode } from '../../common/sequence';
import { parse, zs } from '../../common/validation';
import { CourierAccount, Lookup, Setting, Warehouse } from '../../entities';
import { COURIER_PROVIDERS, DEFAULT_SETTINGS, LOOKUP_TYPES } from './registry';
import { tr, trm, ze } from '../../common/i18n';
import { randomBytes } from 'crypto';
import { CourierService } from '../courier/courier.service';

const newToken = () => randomBytes(32).toString('hex');

const lookupSchema = z.object({ type: z.string(), label: zs.text(['নাম', 'Name'], 80), sortOrder: z.coerce.number().int().optional(), active: z.boolean().optional() });

const MAX_LOGO = 300 * 1024;
const settingSchemas: Record<string, z.ZodType> = {
  business: z.object({
    name: zs.text(['ব্যবসার নাম', 'Business name'], 120), phone: zs.optText(40), email: zs.optText(120), address: zs.optText(500), website: zs.optText(200),
    // SVG-এ script থাকতে পারে, তাই শুধু PNG/JPEG/WebP
    logo: z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, ze('Logo PNG, JPG বা WebP হতে হবে', 'Logo must be PNG, JPG or WebP')).max(Math.ceil(MAX_LOGO * 1.37), ze('Logo ৩০০ KB-এর ছোট হতে হবে', 'Logo must be smaller than 300 KB')).nullable().optional(),
  }),
  invoice: z.object({
    paperSize: z.enum(['A4', 'A5', 'thermal80']), footerNote: zs.optText(500),
    showSku: z.boolean(), showCustomerPhone: z.boolean(), showLogo: z.boolean(),
  }),
  orders: z.object({
    codAlertDays: z.coerce.number().int().min(1).max(90),
    riskReturns: z.coerce.number().int().min(1).max(20),
    defaultPackagingCost: zs.money(['Packaging খরচ', 'Packaging cost']),
    requireAdvanceForRisky: z.boolean(),
  }),
};

@Controller()
export class SettingsController {
  constructor(
    private ds: DataSource,
    @InjectRepository(Lookup) private lookups: Repository<Lookup>,
    @InjectRepository(Setting) private settings: Repository<Setting>,
    @InjectRepository(Warehouse) private warehouses: Repository<Warehouse>,
    @InjectRepository(CourierAccount) private couriers: Repository<CourierAccount>,
    private courierSvc: CourierService,
  ) {}

  // ───── Dynamic তালিকা ─────
  /** সব logged-in user dropdown-এর জন্য পড়তে পারে */
  @Get('lookups/types') types() { return LOOKUP_TYPES.map(({ type, label }) => ({ type, label: trm(label) })); }

  @Get('lookups')
  listLookups(@Query('type') type?: string, @Query('all') all?: string) {
    return this.lookups.find({ where: { ...(type ? { type } : {}), ...(all ? {} : { active: true }) }, order: { type: 'ASC', sortOrder: 'ASC', label: 'ASC' } });
  }

  @Perm('settings.lists') @Post('lookups')
  async createLookup(@Body() body: any) {
    const b = parse(lookupSchema, body);
    if (!LOOKUP_TYPES.some((t) => t.type === b.type)) throw new BadRequestException(tr('তালিকার ধরন ঠিক নেই', 'Invalid list type'));
    if (await this.lookups.findOne({ where: { type: b.type, label: b.label } })) throw new ConflictException(tr(`"${b.label}" আগে থেকেই আছে`, `"${b.label}" already exists`));
    return this.lookups.save(this.lookups.create({ ...b, sortOrder: b.sortOrder ?? 0, active: b.active ?? true }));
  }

  @Perm('settings.lists') @Put('lookups/:id')
  async updateLookup(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    const l = await this.lookups.findOne({ where: { id } });
    if (!l) throw new NotFoundException();
    const b = parse(lookupSchema.partial(), body);
    if (b.label && b.label !== l.label && (await this.lookups.findOne({ where: { type: l.type, label: b.label } }))) throw new ConflictException(tr(`"${b.label}" আগে থেকেই আছে`, `"${b.label}" already exists`));
    Object.assign(l, { label: b.label ?? l.label, sortOrder: b.sortOrder ?? l.sortOrder, active: b.active ?? l.active });
    return this.lookups.save(l);
  }

  /** ব্যবহার হয়ে থাকলে মোছা যায় না; বন্ধ (inactive) করুন */
  @Perm('settings.lists') @Delete('lookups/:id')
  async deleteLookup(@Param('id', ParseIntPipe) id: number) {
    const used = await this.ds.query(
      `SELECT (SELECT COUNT(*) FROM product WHERE "categoryId" = $1 OR "unitId" = $1) + (SELECT COUNT(*) FROM supplier_payment WHERE "methodId" = $1)
            + (SELECT COUNT(*) FROM customer WHERE "sourceId" = $1 OR "customerTypeId" = $1)
            + (SELECT COUNT(*) FROM expense WHERE "typeId" = $1) + (SELECT COUNT(*) FROM sales_order WHERE "sourceId" = $1) AS n`, [id]);
    if (Number(used[0].n) > 0) throw new ConflictException(tr('এটা ব্যবহার হয়েছে, মোছা যাবে না। বন্ধ করে দিন।', 'This is in use and cannot be deleted. Deactivate it instead.'));
    await this.lookups.delete(id);
    return { ok: true };
  }

  // ───── ব্যবসার তথ্য ও invoice ─────
  @Get('settings/:key')
  async getSetting(@Param('key') key: string) {
    if (!(key in DEFAULT_SETTINGS)) throw new NotFoundException();
    const s = await this.settings.findOne({ where: { key } });
    return { ...DEFAULT_SETTINGS[key], ...(s?.value ?? {}) };
  }

  @Perm('settings.business') @Put('settings/:key')
  async putSetting(@Param('key') key: string, @Body() body: any) {
    const schema = settingSchemas[key];
    if (!schema) throw new NotFoundException();
    const value = parse(schema, body);
    await this.settings.save({ key, value });
    return value;
  }

  // ───── গুদাম ─────
  @Get('warehouses')
  listWarehouses(@Query('all') all?: string) {
    return this.warehouses.find({ where: all ? {} : { active: true }, order: { isDefault: 'DESC', code: 'ASC' } });
  }

  @Perm('warehouses.manage') @Post('warehouses')
  async createWarehouse(@Body() body: any) {
    const b = parse(z.object({ name: zs.text(['গুদামের নাম', 'Warehouse name'], 80), address: zs.optText(500), isDefault: z.boolean().optional() }), body);
    return this.ds.transaction(async (em) => {
      if (b.isDefault) await em.update(Warehouse, { isDefault: true }, { isDefault: false });
      const count = await em.count(Warehouse);
      const w = em.create(Warehouse, { ...b, code: await nextSimpleCode(em, 'W', 2), isDefault: b.isDefault || count === 0 });
      return em.save(w);
    });
  }

  @Perm('warehouses.manage') @Put('warehouses/:id')
  async updateWarehouse(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    const b = parse(z.object({ name: zs.text(['গুদামের নাম', 'Warehouse name'], 80).optional(), address: zs.optText(500), isDefault: z.boolean().optional(), active: z.boolean().optional() }), body);
    return this.ds.transaction(async (em) => {
      const w = await em.findOne(Warehouse, { where: { id } });
      if (!w) throw new NotFoundException();
      if (b.active === false) {
        if (w.isDefault) throw new BadRequestException(tr('Default গুদাম বন্ধ করা যাবে না; আগে অন্য গুদামকে default করুন', 'The default warehouse cannot be deactivated; make another warehouse the default first'));
        const [{ n }] = await em.query(`SELECT COUNT(*)::int AS n FROM stock_level WHERE "warehouseId" = $1 AND "onHand" <> 0`, [id]);
        if (n > 0) throw new BadRequestException(tr('এই গুদামে এখনো মাল আছে। আগে transfer করে খালি করুন।', 'This warehouse still has stock. Transfer it out first.'));
      }
      if (b.isDefault) await em.update(Warehouse, { isDefault: true }, { isDefault: false });
      Object.assign(w, { name: b.name ?? w.name, address: b.address !== undefined ? b.address : w.address, active: b.active ?? w.active, isDefault: b.isDefault ?? w.isDefault });
      return em.save(w);
    });
  }

  // ───── Courier account ─────
  @Perm('couriers.manage') @Get('couriers/providers')
  providers() {
    return COURIER_PROVIDERS.map((p) => ({
      ...p, label: trm(p.label), webhook: p.webhook ? trm(p.webhook) : null,
      options: p.options.map((o) => ({ ...o, label: trm(o.label), choices: o.choices?.map((c) => ({ value: c.value, label: trm(c.label) })) })),
    }));
  }

  /** ship করার সময় courier বাছতে: শুধু নাম (credential নয়), যেকোনো login করা user */
  @Get('couriers/options')
  async courierOptions() {
    const rows = await this.couriers.find({ where: { active: true }, order: { isDefault: 'DESC', name: 'ASC' } });
    return rows.map((c) => ({ id: c.id, name: c.name, provider: c.provider, isDefault: c.isDefault, hasApi: !!COURIER_PROVIDERS.find((p) => p.key === c.provider)?.api }));
  }

  @Perm('couriers.manage') @Get('couriers')
  async listCouriers() {
    const rows = await this.couriers.createQueryBuilder('c').addSelect('c.credentials').addSelect('c.webhookToken').orderBy('c.provider').addOrderBy('c.name').getMany();
    return rows.map((c) => this.publicCourier(c));
  }

  @Perm('couriers.manage') @Post('couriers')
  async createCourier(@Body() body: any) {
    const b = this.courierBody(body, true);
    return this.ds.transaction(async (em) => {
      if (b.isDefault) await em.update(CourierAccount, { isDefault: true }, { isDefault: false });
      const c = em.create(CourierAccount, {
        provider: b.provider, name: b.name, note: b.note ?? null, active: b.active ?? true, isDefault: !!b.isDefault,
        credentials: encryptJson(b.credentials ?? {}), options: b.options ?? {}, webhookToken: newToken(),
      });
      return this.publicCourier(await em.save(c));
    });
  }

  /** credentials-এ খালি ঘর = আগের মান থাকবে (যাতে পুরো key আবার লিখতে না হয়) */
  @Perm('couriers.manage') @Put('couriers/:id')
  async updateCourier(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    const b = this.courierBody(body, false);
    return this.ds.transaction(async (em) => {
      const c = await em.createQueryBuilder(CourierAccount, 'c').addSelect('c.credentials').addSelect('c.webhookToken').where('c.id = :id', { id }).getOne();
      if (!c) throw new NotFoundException();
      if (b.provider && b.provider !== c.provider) throw new BadRequestException(tr('Courier-এর ধরন বদলানো যাবে না; নতুন account যোগ করুন', 'The courier type cannot be changed; add a new account instead'));
      if (b.isDefault) await em.update(CourierAccount, { isDefault: true }, { isDefault: false });
      const old = decryptJson<Record<string, string>>(c.credentials) ?? {};
      const merged = { ...old };
      for (const [k, v] of Object.entries(b.credentials ?? {})) if (v) merged[k] = v;
      Object.assign(c, { name: b.name ?? c.name, note: b.note !== undefined ? b.note : c.note, active: b.active ?? c.active, isDefault: b.isDefault ?? c.isDefault, credentials: encryptJson(merged), options: b.options ? this.cleanOptions(c.provider, b.options) : c.options });
      this.courierSvc.forget(c.id);
      return this.publicCourier(await em.save(c));
    });
  }

  /** Webhook-এর token নতুন করা (পুরনোটা ফাঁস হলে); courier panel-এ নতুনটা বসাতে হবে */
  @Perm('couriers.manage') @Post('couriers/:id/webhook-token')
  async rotateToken(@Param('id', ParseIntPipe) id: number) {
    const c = await this.couriers.findOne({ where: { id } });
    if (!c) throw new NotFoundException();
    await this.couriers.update(id, { webhookToken: newToken() });
    const fresh = await this.couriers.createQueryBuilder('c').addSelect('c.credentials').addSelect('c.webhookToken').where('c.id = :id', { id }).getOneOrFail();
    return this.publicCourier(fresh);
  }

  @Perm('couriers.manage') @Delete('couriers/:id')
  async deleteCourier(@Param('id', ParseIntPipe) id: number) {
    const [{ n }] = await this.ds.query(`SELECT (SELECT COUNT(*) FROM sales_order WHERE "courierId" = $1) + (SELECT COUNT(*) FROM courier_payout WHERE "courierId" = $1) AS n`, [id]);
    if (Number(n) > 0) throw new ConflictException(tr('এই courier-এ অর্ডার পাঠানো হয়েছে, মোছা যাবে না। বন্ধ করে দিন।', 'Orders were sent with this courier, so it cannot be deleted. Deactivate it instead.'));
    await this.couriers.delete(id);
    this.courierSvc.forget(id);
    return { ok: true };
  }

  private courierBody(body: any, creating: boolean) {
    const schema = z.object({
      provider: z.string(), name: zs.text(['Account-এর নাম', 'Account name'], 80), note: zs.optText(500),
      active: z.boolean().optional(), isDefault: z.boolean().optional(),
      credentials: z.record(z.string(), z.string().max(500)).optional(),
      options: z.record(z.string(), z.union([z.string().max(100), z.boolean(), z.number()])).optional(),
    });
    const b = parse(creating ? schema : schema.partial(), body);
    const prov = COURIER_PROVIDERS.find((p) => p.key === (b.provider ?? undefined));
    if (creating && !prov) throw new BadRequestException(tr('Courier বাছুন', 'Select a courier'));
    if (b.credentials && prov) {
      const allowed = prov.fields.map((f) => f.key);
      b.credentials = Object.fromEntries(Object.entries(b.credentials).filter(([k]) => allowed.includes(k)).map(([k, v]) => [k, v.trim()]));
      if (creating) for (const f of prov.fields) if (!b.credentials[f.key]) throw new BadRequestException(tr(`${f.label} দিন`, `${f.label} is required`));
    }
    if (b.options && prov) b.options = this.cleanOptions(prov.key, b.options);
    return b;
  }

  /** শুধু এই courier-এর চেনা option */
  private cleanOptions(provider: string, o: Record<string, any>) {
    const defs = COURIER_PROVIDERS.find((p) => p.key === provider)?.options ?? [];
    return Object.fromEntries(Object.entries(o).filter(([k]) => defs.some((d) => d.key === k)));
  }

  private publicCourier(c: CourierAccount) {
    const prov = COURIER_PROVIDERS.find((p) => p.key === c.provider);
    const creds = decryptJson<Record<string, string>>(c.credentials) ?? {};
    const shown = Object.fromEntries((prov?.fields ?? []).map((f) => [f.key, creds[f.key] ? (f.secret ? mask(creds[f.key]) : creds[f.key]) : '']));
    const { credentials, webhookToken, ...rest } = c;
    return {
      ...rest, providerLabel: prov ? trm(prov.label) : c.provider, credentials: shown, hasApi: !!prov?.api,
      webhookPath: prov?.api && webhookToken ? `/api/courier-webhook/${webhookToken}` : null, webhookToken: prov?.api ? webhookToken ?? null : null,
    };
  }
}
