import { Body, Controller, Get, Post, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { AuditLog, User } from '../entities';
import { ALL_PERMISSIONS, PERMISSION_GROUPS } from '../permissions';
import { AuthUser, CurrentUser, Public } from './decorators';

@Controller('auth')
export class AuthController {
  constructor(private jwt: JwtService, @InjectRepository(User) private users: Repository<User>, @InjectRepository(AuditLog) private audit: Repository<AuditLog>) {}

  @Public() @Post('login')
  async login(@Body() b: { username: string; password: string }) {
    const user = await this.users.findOne({ where: { username: String(b.username || '').trim().toLowerCase() }, select: { id: true, name: true, username: true, passwordHash: true, active: true } });
    const ok = user && user.active && (await bcrypt.compare(String(b.password || ''), user.passwordHash));
    if (!ok) throw new UnauthorizedException('Username বা password ভুল');
    await this.audit.save({ userId: user.id, userName: user.name, method: 'LOGIN', path: '/auth/login', statusCode: 200 });
    return { token: await this.jwt.signAsync({ sub: user.id }) };
  }

  @Get('me') me(@CurrentUser() u: AuthUser) { return u; }

  @Get('permissions') permissions() { return { groups: PERMISSION_GROUPS, all: ALL_PERMISSIONS }; }

  @Post('change-password')
  async changePassword(@CurrentUser() u: AuthUser, @Body() b: { oldPassword: string; newPassword: string }) {
    if (!b.newPassword || b.newPassword.length < 6) throw new UnauthorizedException('নতুন password কমপক্ষে ৬ অক্ষর');
    const user = await this.users.findOne({ where: { id: u.id }, select: { id: true, passwordHash: true } });
    if (!(await bcrypt.compare(String(b.oldPassword || ''), user.passwordHash))) throw new UnauthorizedException('পুরনো password ভুল');
    await this.users.update(u.id, { passwordHash: await bcrypt.hash(b.newPassword, 10) });
    return { ok: true };
  }
}
