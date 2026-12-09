import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Observable, tap } from 'rxjs';
import { Repository } from 'typeorm';
import { AuditLog } from './entities';

// এই key-গুলোর মান log-এ কখনো লেখা হয় না (যেকোনো গভীরতায়)
const SENSITIVE = /pass(word)?|secret|token|api_?key|credentials|logo/i;
const clean = (o: any, depth = 0): any => {
  if (!o || typeof o !== 'object' || depth > 5) return o;
  if (Array.isArray(o)) return o.map((x) => clean(x, depth + 1));
  const c: any = {};
  for (const [k, v] of Object.entries(o)) c[k] = SENSITIVE.test(k) ? '***' : clean(v, depth + 1);
  return c;
};

// কে কোন data বদলাল — সব POST/PUT/PATCH/DELETE এর log
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(@InjectRepository(AuditLog) private repo: Repository<AuditLog>) {}
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<any> {
    const req = ctx.switchToHttp().getRequest();
    const res = ctx.switchToHttp().getResponse();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) || req.originalUrl.includes('/auth/') || req.originalUrl.includes('/courier-webhook/')) return next.handle();
    const save = (status: number) =>
      this.repo.save({ userId: req.user?.id, userName: req.user?.name, method: req.method, path: req.originalUrl, body: clean(req.body), statusCode: status }).catch(() => undefined);
    return next.handle().pipe(tap({ next: () => save(res.statusCode), error: (e) => save(e?.status || 500) }));
  }
}
