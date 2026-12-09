import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Observable, tap } from 'rxjs';
import { Repository } from 'typeorm';
import { AuditLog } from './entities';

const SENSITIVE = ['password', 'newPassword', 'oldPassword', 'passwordHash'];
const clean = (o: any) => {
  if (!o || typeof o !== 'object') return o;
  const c = Array.isArray(o) ? [...o] : { ...o };
  for (const k of SENSITIVE) if (k in c) c[k] = '***';
  return c;
};

// কে কোন data বদলাল — সব POST/PUT/PATCH/DELETE এর log
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(@InjectRepository(AuditLog) private repo: Repository<AuditLog>) {}
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<any> {
    const req = ctx.switchToHttp().getRequest();
    const res = ctx.switchToHttp().getResponse();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) || req.originalUrl.includes('/auth/login')) return next.handle();
    const save = (status: number) =>
      this.repo.save({ userId: req.user?.id, userName: req.user?.name, method: req.method, path: req.originalUrl, body: clean(req.body), statusCode: status }).catch(() => undefined);
    return next.handle().pipe(tap({ next: () => save(res.statusCode), error: (e) => save(e?.status || 500) }));
  }
}
