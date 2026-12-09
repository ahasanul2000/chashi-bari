import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../entities';
import { ALL_PERMISSIONS } from '../permissions';
import { AuthUser } from './decorators';
import { tr, ze } from '../common/i18n';

export function toAuthUser(user: User): AuthUser {
  const isOwner = user.roles.some((r) => r.isOwner);
  const perms = isOwner ? ALL_PERMISSIONS : [...new Set(user.roles.flatMap((r) => r.permissions))].filter((p) => ALL_PERMISSIONS.includes(p));
  const wh = user.warehouses.filter((w) => w.active).map((w) => w.id);
  return {
    id: user.id, name: user.name, username: user.username, roles: user.roles.map((r) => r.name), isOwner, permissions: perms,
    // Owner সব গুদাম দেখেন; অন্যদের তালিকা খালি হলে সব গুদাম
    warehouseIds: isOwner || user.warehouses.length === 0 ? null : wh,
  };
}

// প্রতিটি request-এ user ও role DB থেকে নতুন করে পড়া হয়, তাই permission বদলালে সঙ্গে সঙ্গে কার্যকর হয়।
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private jwt: JwtService, @InjectRepository(User) private users: Repository<User>) {}

  async canActivate(ctx: ExecutionContext) {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>('public', targets)) return true;

    const req = ctx.switchToHttp().getRequest();
    const header: string = req.headers['authorization'] || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new UnauthorizedException(tr('Login করুন', 'Please log in'));
    let payload: any;
    try { payload = await this.jwt.verifyAsync(token); } catch { throw new UnauthorizedException(tr('Session শেষ, আবার login করুন', 'Session expired, please log in again')); }

    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (!user || !user.active) throw new UnauthorizedException(tr('এই user বন্ধ বা নেই', 'This user is inactive or does not exist'));
    const au = toAuthUser(user);
    req.user = au;

    const required = this.reflector.getAllAndOverride<string[]>('perms', targets);
    if (required?.length && !required.every((p) => au.permissions.includes(p))) throw new ForbiddenException(tr('এই কাজের অনুমতি নেই', 'You do not have permission to do this'));
    const any = this.reflector.getAllAndOverride<string[]>('anyPerms', targets);
    if (any?.length && !any.some((p) => au.permissions.includes(p))) throw new ForbiddenException(tr('এই কাজের অনুমতি নেই', 'You do not have permission to do this'));
    return true;
  }
}
