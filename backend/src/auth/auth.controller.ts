import { BadRequestException, Body, Controller, Get, HttpException, HttpStatus, Ip, Post, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { AuditLog, User } from '../entities';
import { PERMISSION_GROUPS } from '../permissions';
import { AuthUser, CurrentUser, Public } from './decorators';

// বারবার ভুল password: ১৫ মিনিটে ৫ বার ভুল হলে ১৫ মিনিট বন্ধ (username + IP অনুযায়ী)
const WINDOW = 15 * 60 * 1000, MAX_FAILS = 5;
const fails = new Map<string, { n: number; first: number }>();

@Controller('auth')
export class AuthController {
  constructor(private jwt: JwtService, @InjectRepository(User) private users: Repository<User>, @InjectRepository(AuditLog) private audit: Repository<AuditLog>) {}

  @Public() @Post('login')
  async login(@Body() b: { username: string; password: string }, @Ip() ip: string) {
    const username = String(b?.username || '').trim().toLowerCase();
    const k = `${username}|${ip}`;
    const f = fails.get(k);
    if (f && Date.now() - f.first < WINDOW && f.n >= MAX_FAILS) throw new HttpException('অনেকবার ভুল হয়েছে, ১৫ মিনিট পর আবার চেষ্টা করুন', HttpStatus.TOO_MANY_REQUESTS);

    const user = await this.users.findOne({ where: { username }, select: { id: true, name: true, username: true, passwordHash: true, active: true } });
    const ok = user && user.active && (await bcrypt.compare(String(b?.password || ''), user.passwordHash));
    if (!ok) {
      const cur = f && Date.now() - f.first < WINDOW ? f : { n: 0, first: Date.now() };
      fails.set(k, { n: cur.n + 1, first: cur.first });
      throw new UnauthorizedException('Username বা password ভুল');
    }
    fails.delete(k);
    await this.audit.save({ userId: user.id, userName: user.name, method: 'LOGIN', path: '/auth/login', statusCode: 200 });
    return { token: await this.jwt.signAsync({ sub: user.id }) };
  }

  @Get('me') me(@CurrentUser() u: AuthUser) { return u; }

  @Get('permissions') permissions() { return PERMISSION_GROUPS; }

  @Post('change-password')
  async changePassword(@CurrentUser() u: AuthUser, @Body() b: { oldPassword: string; newPassword: string }) {
    if (!b.newPassword || b.newPassword.length < 8) throw new BadRequestException('নতুন password কমপক্ষে ৮ অক্ষর');
    const user = await this.users.findOne({ where: { id: u.id }, select: { id: true, passwordHash: true } });
    if (!(await bcrypt.compare(String(b.oldPassword || ''), user.passwordHash))) throw new BadRequestException('পুরনো password ভুল');
    await this.users.update(u.id, { passwordHash: await bcrypt.hash(b.newPassword, 10) });
    return { ok: true };
  }
}
