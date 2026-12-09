import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { DataSource, EntityManager, In } from 'typeorm';
import { z } from 'zod';
import { AuthUser, CurrentUser, Perm } from '../auth/decorators';
import { ListQuery, like } from '../common/pagination';
import { parse, zs } from '../common/validation';
import { AuditLog, Role, User, Warehouse } from '../entities';
import { ALL_PERMISSIONS } from '../permissions';
import { tr, ze } from '../common/i18n';

const userSchema = z.object({
  name: zs.text(['নাম', 'Name'], 80),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/, ze('Username ৩-৩২ অক্ষর: ইংরেজি ছোট হাতের অক্ষর, সংখ্যা, . _ -', 'Username: 3-32 characters, lowercase letters, digits, . _ -')).optional(),
  password: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(8, ze('Password কমপক্ষে ৮ অক্ষর', 'Password must be at least 8 characters')).max(100).optional()),
  roleIds: z.array(z.coerce.number().int().positive()).min(1, ze('কমপক্ষে একটা role দিন', 'Select at least one role')),
  warehouseIds: z.array(z.coerce.number().int().positive()).default([]),
  active: z.boolean().default(true),
});
const roleSchema = z.object({ name: zs.text(['Role-এর নাম', 'Role name'], 60), description: zs.optText(300), permissions: z.array(z.string()).default([]) });

const presentUser = (u: User) => ({
  id: u.id, name: u.name, username: u.username, active: u.active, createdAt: u.createdAt,
  roles: u.roles.map((r) => ({ id: r.id, name: r.name, isOwner: r.isOwner })),
  warehouses: u.warehouses.map((w) => ({ id: w.id, name: w.name })),
});

@Controller()
export class AdminController {
  constructor(private ds: DataSource) {}

  // ───── Staff ─────
  @Perm('users.manage') @Get('users')
  async listUsers() {
    const users = await this.ds.getRepository(User).find({ order: { id: 'ASC' } });
    return users.map(presentUser);
  }

  @Perm('users.manage') @Post('users')
  async createUser(@Body() body: any, @CurrentUser() me: AuthUser) {
    const b = parse(userSchema.required({ username: true, password: true }), body);
    return this.ds.transaction(async (em) => {
      if (await em.findOne(User, { where: { username: b.username } })) throw new ConflictException(tr('এই username আগে থেকেই আছে', 'This username is already taken'));
      const { roles, warehouses } = await this.refs(em, b, me);
      const u = em.create(User, { name: b.name, username: b.username, passwordHash: await bcrypt.hash(b.password, 10), roles, warehouses, active: b.active });
      return presentUser(await em.save(u));
    });
  }

  @Perm('users.manage') @Put('users/:id')
  async updateUser(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() me: AuthUser) {
    const b = parse(userSchema, body);
    return this.ds.transaction(async (em) => {
      const u = await em.findOne(User, { where: { id } });
      if (!u) throw new NotFoundException();
      const { roles, warehouses } = await this.refs(em, b, me);
      const wasOwner = u.roles.some((r) => r.isOwner) && u.active;
      const staysOwner = roles.some((r) => r.isOwner) && b.active;
      if (wasOwner && !staysOwner) await this.assertAnotherOwner(em, id);
      if (id === me.id && !b.active) throw new BadRequestException(tr('নিজেকে বন্ধ করা যাবে না', 'You cannot deactivate yourself'));
      Object.assign(u, { name: b.name, roles, warehouses, active: b.active });
      if (b.password) u.passwordHash = await bcrypt.hash(b.password, 10);
      await em.save(u);
      return presentUser(u);
    });
  }

  // ───── Role ─────
  @Perm('roles.manage') @Get('roles')
  async listRoles() {
    const roles = await this.ds.getRepository(Role).find({ order: { isOwner: 'DESC', name: 'ASC' } });
    const counts = await this.ds.query(`SELECT "roleId", COUNT(*)::int AS n FROM user_roles GROUP BY "roleId"`);
    const cm = new Map(counts.map((c: any) => [c.roleId, c.n]));
    return roles.map((r) => ({ ...r, permissions: r.isOwner ? ALL_PERMISSIONS : r.permissions, userCount: cm.get(r.id) ?? 0 }));
  }

  /** Staff form-এর dropdown: users.manage থাকলেই role-এর নাম দেখা যায় */
  @Perm('users.manage') @Get('roles/options')
  async roleOptions() {
    const roles = await this.ds.getRepository(Role).find({ order: { isOwner: 'DESC', name: 'ASC' } });
    return roles.map((r) => ({ id: r.id, name: r.name, isOwner: r.isOwner, description: r.description }));
  }

  @Perm('roles.manage') @Post('roles')
  async createRole(@Body() body: any) {
    const b = parse(roleSchema, body);
    const repo = this.ds.getRepository(Role);
    if (await repo.findOne({ where: { name: b.name } })) throw new ConflictException(tr('এই নামে role আছে', 'A role with this name already exists'));
    return repo.save(repo.create({ name: b.name, description: b.description ?? null, permissions: clean(b.permissions) }));
  }

  @Perm('roles.manage') @Put('roles/:id')
  async updateRole(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    const b = parse(roleSchema, body);
    const repo = this.ds.getRepository(Role);
    const r = await repo.findOne({ where: { id } });
    if (!r) throw new NotFoundException();
    if (r.isOwner) throw new BadRequestException(tr('Owner role বদলানো যাবে না', 'The Owner role cannot be changed'));
    if (b.name !== r.name && (await repo.findOne({ where: { name: b.name } }))) throw new ConflictException(tr('এই নামে role আছে', 'A role with this name already exists'));
    Object.assign(r, { name: b.name, description: b.description ?? null, permissions: clean(b.permissions) });
    return repo.save(r);
  }

  /** একটা role-এর permission নিয়ে নতুন role */
  @Perm('roles.manage') @Post('roles/:id/copy')
  async copyRole(@Param('id', ParseIntPipe) id: number) {
    const repo = this.ds.getRepository(Role);
    const r = await repo.findOne({ where: { id } });
    if (!r) throw new NotFoundException();
    const copyWord = tr('কপি', 'copy');
    let name = `${r.name} (${copyWord})`, n = 2;
    while (await repo.findOne({ where: { name } })) name = `${r.name} (${copyWord} ${n++})`;
    return repo.save(repo.create({ name, description: r.description, permissions: r.isOwner ? ALL_PERMISSIONS : r.permissions }));
  }

  @Perm('roles.manage') @Delete('roles/:id')
  async deleteRole(@Param('id', ParseIntPipe) id: number) {
    const r = await this.ds.getRepository(Role).findOne({ where: { id } });
    if (!r) throw new NotFoundException();
    if (r.isOwner) throw new BadRequestException(tr('Owner role মোছা যাবে না', 'The Owner role cannot be deleted'));
    const [{ n }] = await this.ds.query(`SELECT COUNT(*)::int AS n FROM user_roles WHERE "roleId" = $1`, [id]);
    if (n) throw new ConflictException(tr(`এই role-এ ${n} জন staff আছেন, আগে তাদের role বদলান`, `${n} staff member(s) have this role. Change their role first.`));
    await this.ds.getRepository(Role).delete(id);
    return { ok: true };
  }

  // ───── Audit log ─────
  @Perm('audit.view') @Get('audit')
  async auditLog(@Query() q: ListQuery) {
    const page = Math.max(1, Number(q.page) || 1), pageSize = Math.min(200, Math.max(1, Number(q.pageSize) || 50));
    const qb = this.ds.getRepository(AuditLog).createQueryBuilder('a').orderBy('a.id', 'DESC');
    if (q.userId) qb.andWhere('a.userId = :u', { u: Number(q.userId) });
    if (q.q) qb.andWhere('(a.path ILIKE :q OR a."userName" ILIKE :q)', { q: like(q.q) });
    if (q.from) qb.andWhere('a.createdAt >= :from', { from: q.from });
    if (q.to) qb.andWhere(`a.createdAt < (:to::date + 1)`, { to: q.to });
    const [rows, total] = await qb.skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
    return { rows, total, page, pageSize };
  }

  private async refs(em: EntityManager, b: { roleIds: number[]; warehouseIds: number[] }, me: AuthUser) {
    const roles = await em.find(Role, { where: { id: In(b.roleIds) } });
    if (roles.length !== new Set(b.roleIds).size) throw new BadRequestException(tr('Role পাওয়া যায়নি', 'Role not found'));
    // Owner role শুধু Owner-ই দিতে পারেন
    if (roles.some((r) => r.isOwner) && !me.isOwner) throw new BadRequestException(tr('Owner role শুধু Owner দিতে পারেন', 'Only an Owner can grant the Owner role'));
    const warehouses = b.warehouseIds.length ? await em.find(Warehouse, { where: { id: In(b.warehouseIds) } }) : [];
    if (warehouses.length !== new Set(b.warehouseIds).size) throw new BadRequestException(tr('গুদাম পাওয়া যায়নি', 'Warehouse not found'));
    return { roles, warehouses };
  }

  /** শেষ চালু Owner-কে সরানো যাবে না, নইলে কেউ system-এ ঢুকতে পারবে না */
  private async assertAnotherOwner(em: EntityManager, exceptUserId: number) {
    const [{ n }] = await em.query(
      `SELECT COUNT(DISTINCT u.id)::int AS n FROM "user" u JOIN user_roles ur ON ur."userId" = u.id JOIN role r ON r.id = ur."roleId"
       WHERE r."isOwner" AND u.active AND u.id <> $1`, [exceptUserId]);
    if (!n) throw new BadRequestException(tr('এটাই শেষ চালু Owner। আগে অন্য কাউকে Owner করুন।', 'This is the last active Owner. Make someone else an Owner first.'));
  }
}

const clean = (p: string[]) => [...new Set(p)].filter((x) => ALL_PERMISSIONS.includes(x));
