import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { AuthUser, CurrentUser, Perm } from '../auth/decorators';
import { AuditLog, Role, User } from '../entities';
import { ALL_PERMISSIONS } from '../permissions';

@Controller()
export class AdminController {
  constructor(@InjectRepository(User) private users: Repository<User>, @InjectRepository(Role) private roles: Repository<Role>, @InjectRepository(AuditLog) private audit: Repository<AuditLog>) {}

  // ---- Users ----
  @Perm('users.manage') @Get('users') listUsers() { return this.users.find({ order: { id: 'ASC' } }); }

  @Perm('users.manage') @Post('users')
  async createUser(@Body() b: any) {
    const username = String(b.username || '').trim().toLowerCase();
    if (!b.name || !username) throw new BadRequestException('নাম ও username দিন');
    if (!b.password || String(b.password).length < 6) throw new BadRequestException('Password কমপক্ষে ৬ অক্ষর');
    if (await this.users.findOne({ where: { username } })) throw new ConflictException('এই username আছে');
    const role = await this.roles.findOne({ where: { id: Number(b.roleId) } });
    if (!role) throw new BadRequestException('Role বাছুন');
    const u = await this.users.save(this.users.create({ name: b.name, username, role, passwordHash: await bcrypt.hash(String(b.password), 10) }));
    return { id: u.id };
  }

  @Perm('users.manage') @Put('users/:id')
  async updateUser(@Param('id', ParseIntPipe) id: number, @Body() b: any, @CurrentUser() me: AuthUser) {
    const u = await this.users.findOne({ where: { id } });
    if (!u) throw new NotFoundException();
    if (id === me.id && (b.active === false || (b.roleId && Number(b.roleId) !== u.role.id))) throw new BadRequestException('নিজের role বা active অবস্থা বদলানো যাবে না');
    if (b.name) u.name = b.name;
    if (b.active !== undefined) u.active = !!b.active;
    if (b.roleId) { const r = await this.roles.findOne({ where: { id: Number(b.roleId) } }); if (!r) throw new BadRequestException('Role নেই'); u.role = r; }
    await this.users.save(u);
    if (b.password) {
      if (String(b.password).length < 6) throw new BadRequestException('Password কমপক্ষে ৬ অক্ষর');
      await this.users.update(id, { passwordHash: await bcrypt.hash(String(b.password), 10) });
    }
    return { ok: true };
  }

  // ---- Roles ----
  @Perm('roles.manage', 'users.manage') @Get('roles') listRoles() { return this.roles.find({ order: { id: 'ASC' } }); }

  @Perm('roles.manage') @Post('roles')
  async createRole(@Body() b: any) {
    const name = String(b.name || '').trim();
    if (!name) throw new BadRequestException('Role-এর নাম দিন');
    if (await this.roles.findOne({ where: { name } })) throw new ConflictException('এই নামে role আছে');
    return this.roles.save(this.roles.create({ name, permissions: this.perms(b.permissions) }));
  }

  @Perm('roles.manage') @Put('roles/:id')
  async updateRole(@Param('id', ParseIntPipe) id: number, @Body() b: any) {
    const r = await this.roles.findOne({ where: { id } });
    if (!r) throw new NotFoundException();
    if (r.name === 'Owner') throw new BadRequestException('Owner role বদলানো যাবে না');
    if (b.name) r.name = String(b.name).trim();
    if (b.permissions) r.permissions = this.perms(b.permissions);
    return this.roles.save(r);
  }

  @Perm('roles.manage') @Delete('roles/:id')
  async deleteRole(@Param('id', ParseIntPipe) id: number) {
    const r = await this.roles.findOne({ where: { id } });
    if (!r) throw new NotFoundException();
    if (r.name === 'Owner') throw new BadRequestException('Owner role মোছা যাবে না');
    if (await this.users.count({ where: { role: { id } } })) throw new ConflictException('এই role-এ user আছে, আগে তাদের role বদলান');
    await this.roles.delete(id);
    return { ok: true };
  }

  private perms(p: any): string[] {
    if (!Array.isArray(p)) throw new BadRequestException('permissions তালিকা দিন');
    return p.filter((x) => ALL_PERMISSIONS.includes(x));
  }

  // ---- Audit log ----
  @Perm('audit.view') @Get('audit')
  auditLog(@Query('limit') limit = '200', @Query('userId') userId?: string) {
    return this.audit.find({ where: userId ? { userId: Number(userId) } : {}, order: { id: 'DESC' }, take: Math.min(Number(limit) || 200, 1000) });
  }
}
