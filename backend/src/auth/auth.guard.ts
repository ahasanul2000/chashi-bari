import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../entities';
import { ALL_PERMISSIONS } from '../permissions';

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
    if (!token) throw new UnauthorizedException('Login করুন');
    let payload: any;
    try { payload = await this.jwt.verifyAsync(token); } catch { throw new UnauthorizedException('Session শেষ, আবার login করুন'); }

    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (!user || !user.active) throw new UnauthorizedException('এই user বন্ধ বা নেই');
    const permissions = user.role.name === 'Owner' ? ALL_PERMISSIONS : user.role.permissions.filter(Boolean);
    req.user = { id: user.id, name: user.name, username: user.username, role: user.role.name, permissions };

    const required = this.reflector.getAllAndOverride<string[]>('perms', targets);
    if (required?.length && !required.every((p) => permissions.includes(p))) throw new ForbiddenException('এই কাজের অনুমতি নেই');
    return true;
  }
}
